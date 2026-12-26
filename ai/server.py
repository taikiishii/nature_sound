"""AI 環境音ミキサーのローカルサーバー。

- 画面（web/index.html と合成音の web/dsp.js）を配信する
- 生成の依頼を受け付け、Stable Audio 3 small-sfx で 1 件ずつ順番に生成する
- 生成した 60 秒のループ素材を cache/ に保存する。素材は設定（プロンプト）ごとに 1 つだけ持ち、
  作り直すと新しい乱数で生成して置き換える

使い方（Stable Audio 3 の仮想環境の Python で実行）:
    python server.py              # http://127.0.0.1:8765/ を開く
    python server.py --no-model   # モデルを読み込まずに画面だけ確認する
"""

import netfix  # noqa: F401  (huggingface_hub より先に読み込む)

import argparse
import hashlib
import json
import os
import queue
import random
import re
import shutil
import sys
import threading
import time
import uuid
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import soundfile as sf

from layers import BY_ID, build_prompt, ui_schema
from looping import crossfade_loop, normalize_rms

HERE = Path(__file__).resolve().parent
WEB_DIR = HERE / "web"
CACHE_DIR = Path(os.environ.get("NATURE_SOUND_CACHE", HERE / "cache"))
MODEL_NAME = "small-sfx"
LOOP_SECONDS = 60.0
FADE_SECONDS = 4.0
STEPS = 8
FIRST_SEED = 1  # 最初の生成は再現できるよう固定。作り直しは乱数で決める
MAX_SEED = 2**31 - 1


def clean_gen(layer_id: str, gen) -> dict:
    """画面から来た生成用パラメータを、定義の範囲内の選択肢番号にそろえる。"""
    out = {}
    for p in BY_ID[layer_id]["gen"]:
        v = gen.get(p["id"], p["default"]) if isinstance(gen, dict) else p["default"]
        try:
            v = int(v)
        except (TypeError, ValueError):
            v = p["default"]
        out[p["id"]] = max(0, min(len(p["options"]) - 1, v))
    return out


def key_for(prompt: str) -> str:
    """設定ごとの保存名。生成条件（モデル・ステップ数・長さ）が変われば別の素材になる。"""
    sig = f"{MODEL_NAME}|{STEPS}|{LOOP_SECONDS}|{FADE_SECONDS}|{prompt}"
    return hashlib.sha1(sig.encode("utf-8")).hexdigest()[:20]


def migrate_cache():
    """シードごとに保存していた旧形式の素材を、設定ごとの保存名に移す。

    同じ設定の素材が複数あれば、新しいものを残し、ほかは cache/old/ に退避する（削除はしない）。
    """
    metas = []
    for meta_path in CACHE_DIR.glob("*.json"):
        if meta_path.name == "stats.json":
            continue
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        wav = meta_path.with_suffix(".wav")
        if "prompt" in meta and wav.exists():
            metas.append((wav.stat().st_mtime, meta_path, wav, meta))
    for _, meta_path, wav, meta in sorted(metas, key=lambda m: m[0], reverse=True):
        new = key_for(meta["prompt"])
        if meta_path.stem == new:
            continue
        if (CACHE_DIR / f"{new}.wav").exists():
            old_dir = CACHE_DIR / "old"
            old_dir.mkdir(exist_ok=True)
            shutil.move(str(wav), old_dir / wav.name)
            shutil.move(str(meta_path), old_dir / meta_path.name)
            print(f"moved duplicate {wav.name} to old/", flush=True)
        else:
            os.replace(wav, CACHE_DIR / f"{new}.wav")
            os.replace(meta_path, CACHE_DIR / f"{new}.json")
            print(f"migrated {wav.name} -> {new}.wav", flush=True)


class Engine:
    """モデルの読み込みと、生成ジョブの順番待ち・実行を受け持つ。"""

    def __init__(self, load_model: bool = True):
        self.load_model = load_model
        self.state = "loading" if load_model else "disabled"
        self.error = None
        self.model = None
        self.sr = None
        self.q: queue.Queue = queue.Queue()
        self.jobs: dict = {}
        self.pending: list = []
        self.current = None
        self.lock = threading.Lock()
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        migrate_cache()
        self.stats_path = CACHE_DIR / "stats.json"
        # 生成にかかる秒数 ÷ 生成した音声の秒数。初期値は Core Ultra 7 165U（CPU）での実測値
        self.rate = self._load_rate() or 1.05

    # ---- 生成速度の記録（待ち時間の目安に使う） ----
    def _load_rate(self):
        try:
            return float(json.loads(self.stats_path.read_text(encoding="utf-8"))["rate"])
        except Exception:
            return None

    def _save_rate(self):
        try:
            self.stats_path.write_text(json.dumps({"rate": self.rate}), encoding="utf-8")
        except OSError:
            pass

    def estimate_seconds(self):
        return (LOOP_SECONDS + FADE_SECONDS) * self.rate if self.rate else None

    # ---- 問い合わせ ----
    def describe(self, layer_id: str, gen) -> dict:
        gen = clean_gen(layer_id, gen)
        prompt = build_prompt(layer_id, gen)
        key = key_for(prompt)
        wav = CACHE_DIR / f"{key}.wav"
        cached = wav.exists()
        # 作り直すと同じ URL の中身が変わるので、更新時刻を版として URL に付ける
        ver = wav.stat().st_mtime_ns if cached else 0
        return {
            "layer": layer_id,
            "gen": gen,
            "prompt": prompt,
            "key": key,
            "cached": cached,
            "ver": ver,
            "url": f"/audio/{key}.wav?v={ver}",
        }

    def submit(self, layer_id: str, gen, replace: bool = False) -> dict:
        d = self.describe(layer_id, gen)
        if d["cached"] and not replace:
            return {**d, "id": None, "state": "done"}
        if self.state in ("disabled", "error"):
            reason = self.error or "--no-model で起動"
            return {**d, "id": None, "state": "error", "error": f"モデルが使えない状態です（{reason}）"}
        with self.lock:
            for j in self.jobs.values():
                if j["key"] == d["key"] and j["state"] in ("queued", "running"):
                    return self._view(j)
            seed = random.randint(2, MAX_SEED) if d["cached"] else FIRST_SEED
            j = {**d, "id": uuid.uuid4().hex[:12], "state": "queued", "started": None, "error": None,
                 "replace": d["cached"], "seed": seed}
            self.jobs[j["id"]] = j
            self.pending.append(j["id"])
            view = self._view(j)
        self.q.put(j["id"])
        return view

    def job(self, job_id: str):
        with self.lock:
            j = self.jobs.get(job_id)
            return self._view(j) if j else None

    def _view(self, j: dict) -> dict:  # self.lock を持った状態で呼ぶ
        v = {k: j.get(k) for k in ("id", "layer", "gen", "prompt", "key", "state", "error", "replace")}
        v["estimate"] = self.estimate_seconds()
        if j["state"] == "queued" and j["id"] in self.pending:
            v["position"] = self.pending.index(j["id"]) + 1 + (1 if self.current else 0)
        if j["state"] == "running" and j["started"]:
            v["elapsed"] = time.time() - j["started"]
        return v

    def status(self) -> dict:
        with self.lock:
            cur = self.jobs.get(self.current) if self.current else None
            return {
                "state": self.state,
                "error": self.error,
                "queued": len(self.pending),
                "running": cur["layer"] if cur else None,
                "estimate": self.estimate_seconds(),
                "loop_seconds": LOOP_SECONDS,
            }

    # ---- 実行 ----
    def start(self):
        if self.load_model:
            threading.Thread(target=self._worker, name="generator", daemon=True).start()

    def _worker(self):
        try:
            from stable_audio_3 import StableAudioModel

            t = time.perf_counter()
            self.model = StableAudioModel.from_pretrained(MODEL_NAME, device="cpu")
            self.sr = self.model.model.sample_rate
            self.state = "ready"
            print(f"model ready in {time.perf_counter() - t:.0f}s", flush=True)
        except Exception as e:  # 読み込みに失敗したら画面に理由を出す
            self.state = "error"
            self.error = f"{type(e).__name__}: {e}"
            print("model load failed:", self.error, flush=True)
            return

        while True:
            job_id = self.q.get()
            with self.lock:
                j = self.jobs[job_id]
                if job_id in self.pending:
                    self.pending.remove(job_id)
                j["state"] = "running"
                j["started"] = time.time()
                self.current = job_id
            try:
                if j["replace"] or not (CACHE_DIR / f"{j['key']}.wav").exists():
                    self._generate(j)
                state, err = "done", None
            except Exception as e:
                state, err = "error", f"{type(e).__name__}: {e}"
                print("generation failed:", err, flush=True)
            with self.lock:
                j["state"] = state
                j["error"] = err
                self.current = None

    def _generate(self, j: dict):
        total = LOOP_SECONDS + FADE_SECONDS
        verb = "regenerating" if j["replace"] else "generating"
        print(f"{verb} {j['layer']} seed={j['seed']}: {j['prompt']}", flush=True)
        t = time.perf_counter()
        audio = self.model.generate(prompt=j["prompt"], duration=total, steps=STEPS, seed=j["seed"])
        dt = time.perf_counter() - t
        raw = audio[0].cpu().numpy().T.astype("float32")  # (samples, channels)
        loop = normalize_rms(crossfade_loop(raw, self.sr, LOOP_SECONDS, FADE_SECONDS))
        # 書き終えてから差し替える（生成中も今の素材は読める）
        tmp = CACHE_DIR / f"{j['key']}.tmp.wav"
        sf.write(tmp, loop, self.sr, subtype="PCM_16")
        os.replace(tmp, CACHE_DIR / f"{j['key']}.wav")
        meta = {k: j[k] for k in ("layer", "gen", "seed", "prompt")}
        meta.update(model=MODEL_NAME, steps=STEPS, generate_seconds=round(dt, 1))
        (CACHE_DIR / f"{j['key']}.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
        r = dt / total
        self.rate = 0.5 * self.rate + 0.5 * r if self.rate else r
        self._save_rate()
        print(f"done in {dt:.0f}s", flush=True)


ENGINE: Engine


class Handler(BaseHTTPRequestHandler):
    server_version = "nature-sound/0.2"

    def log_message(self, fmt, *args):  # アクセスログは出さない
        pass

    def _host_ok(self) -> bool:
        # 他のサイトからこのサーバーを操作されないよう、localhost 宛ての要求だけ受け付ける
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
        return host in ("127.0.0.1", "localhost")

    def _send(self, status: int, body: bytes, ctype: str):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _json(self, obj, status: int = 200):
        self._send(status, json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def do_GET(self):
        if not self._host_ok():
            return self._json({"error": "forbidden"}, 403)
        path = self.path.split("?", 1)[0]
        if path in ("/", "/index.html"):
            return self._send(200, (WEB_DIR / "index.html").read_bytes(), "text/html; charset=utf-8")
        if path == "/dsp.js":  # 合成音のエンジン（聞き比べ用）
            return self._send(200, (WEB_DIR / "dsp.js").read_bytes(), "text/javascript; charset=utf-8")
        if path == "/api/schema":
            return self._json({"layers": ui_schema(), "loop_seconds": LOOP_SECONDS})
        if path == "/api/status":
            return self._json(ENGINE.status())
        if path.startswith("/api/jobs/"):
            j = ENGINE.job(path.rsplit("/", 1)[1])
            return self._json(j) if j else self._json({"error": "not found"}, 404)
        m = re.fullmatch(r"/audio/([0-9a-f]{20})\.wav", path)
        if m and (CACHE_DIR / f"{m.group(1)}.wav").exists():
            return self._send(200, (CACHE_DIR / f"{m.group(1)}.wav").read_bytes(), "audio/wav")
        self._json({"error": "not found"}, 404)

    def do_POST(self):
        if not self._host_ok():
            return self._json({"error": "forbidden"}, 403)
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if n > 65536:
                raise ValueError("too large")
            body = json.loads(self.rfile.read(n) or b"{}")
            layer = body.get("layer")
            if layer not in BY_ID:
                raise ValueError("unknown layer")
        except (ValueError, TypeError, json.JSONDecodeError) as e:
            return self._json({"error": f"bad request: {e}"}, 400)
        if self.path == "/api/lookup":
            return self._json(ENGINE.describe(layer, body.get("gen")))
        if self.path == "/api/generate":
            return self._json(ENGINE.submit(layer, body.get("gen"), replace=bool(body.get("replace"))))
        self._json({"error": "not found"}, 404)


def main():
    global ENGINE
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8", errors="replace")
        except AttributeError:
            pass
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-model", action="store_true", help="モデルを読み込まない（画面の確認用）")
    ap.add_argument("--no-browser", action="store_true", help="起動時にブラウザを開かない")
    args = ap.parse_args()

    ENGINE = Engine(load_model=not args.no_model)
    ENGINE.start()
    httpd = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    url = f"http://127.0.0.1:{args.port}/"
    print(f"serving {url}  (cache: {CACHE_DIR})", flush=True)
    if not args.no_browser:
        webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
