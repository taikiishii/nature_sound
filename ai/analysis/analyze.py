"""AI 素材と合成音を、音の特徴で比べるレポートを作る（解析用）。

使い方（ai フォルダーで。numpy と soundfile が入った Python で実行。Stable Audio 3 の仮想環境で動く）:
    python analysis/analyze.py analysis/out/rain.html \
        --pair "雨・森の葉と土" cache/xxxx.wav analysis/out/dsp_rain_100.wav ...

比べる特徴:
- 周波数の分布: 1/3 オクターブごとの平均パワー（全体を 0 dB とした相対値）
- 音程感: 短い区間のスペクトルで、周囲（±約300Hz の中央値）より突き出た山の高さ。粒の音が「音程のある響き」
  （木琴のような音）になっていると大きくなる。区間の音量の上位 10% で測る
- 粒の音: 高域（2kHz 以上）の音量の包絡から、背景より 6dB 以上飛び出した山を数え、1秒あたりの数と飛び出し量を出す
- ゆらぎ: オクターブ帯域ごとの音量（dB）の時間変化の標準偏差
- 左右の広がり: オクターブ帯域ごとの左右の相関（1 で中央に集まった音、0 で左右が無関係な広い音）
"""
import argparse
import html
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 44100
N_FFT, HOP = 2048, 512
OCT = [125, 250, 500, 1000, 2000, 4000, 8000, 16000]


def load(path, max_sec=60.0):
    x, sr = sf.read(str(path), dtype="float32", always_2d=True)
    if sr != SR:
        sys.exit(f"{path}: サンプリング周波数 {sr} には未対応（{SR} のみ）")
    if x.shape[1] == 1:
        x = np.repeat(x, 2, axis=1)
    return x[: int(max_sec * SR), :2]


def stft(x):
    w = np.hanning(N_FFT).astype(np.float32)
    n = 1 + (len(x) - N_FFT) // HOP
    idx = np.arange(N_FFT)[None, :] + HOP * np.arange(n)[:, None]
    return np.fft.rfft(x[idx] * w, axis=1)  # [frames, bins]


def third_octave(P, freqs):
    centers = 1000 * 2.0 ** (np.arange(-13, 13) / 3)  # 約 63Hz〜16kHz
    out = []
    for fc in centers:
        m = (freqs >= fc * 2 ** (-1 / 6)) & (freqs < fc * 2 ** (1 / 6))
        out.append(P[:, m].sum(axis=1).mean() if m.any() else 0.0)
    out = np.array(out)
    return centers, 10 * np.log10(out / out.sum() + 1e-12)


def tonality(Pm, freqs):
    """音量の上位 10% の区間で、1〜8kHz のスペクトルの山が周囲よりどれだけ突き出ているか（dB）。"""
    band = (freqs >= 1000) & (freqs <= 8000)
    db = 10 * np.log10(Pm[:, band] + 1e-12)
    e = Pm[:, band].sum(axis=1)
    sel = db[e >= np.percentile(e, 90)]
    k = 15  # ±15 bin ≒ ±320Hz
    pad = np.pad(sel, ((0, 0), (k, k)), mode="edge")
    win = np.lib.stride_tricks.sliding_window_view(pad, 2 * k + 1, axis=1)
    med = np.median(win, axis=2)
    prom = (sel - med).max(axis=1)
    return float(np.median(prom)), float(np.percentile(prom, 90))


def grains(xm):
    """2kHz 以上の包絡（5ms）から、背景（前後 0.2 秒の中央値）より 6dB 以上の山を粒として数える。"""
    X = np.fft.rfft(xm)
    f = np.fft.rfftfreq(len(xm), 1 / SR)
    X[f < 2000] = 0
    h = np.fft.irfft(X, n=len(xm))
    w = int(0.005 * SR)
    n = len(h) // w
    env = 10 * np.log10((h[: n * w].reshape(n, w) ** 2).mean(axis=1) + 1e-12)
    k = 20
    pad = np.pad(env, k, mode="edge")
    bg = np.median(np.lib.stride_tricks.sliding_window_view(pad, 2 * k + 1), axis=1)
    ex = env - bg
    peak = (ex[1:-1] > 6) & (ex[1:-1] >= ex[:-2]) & (ex[1:-1] > ex[2:])
    v = ex[1:-1][peak]
    sec = len(xm) / SR
    return {
        "rate": float(len(v) / sec),
        "p50": float(np.median(v)) if len(v) else 0.0,
        "p90": float(np.percentile(v, 90)) if len(v) else 0.0,
    }


def octave_stats(PL, PR, CLR, freqs):
    flu, cor = [], []
    for lo in OCT:
        m = (freqs >= lo / np.sqrt(2)) & (freqs < lo * np.sqrt(2))
        e = PL[:, m].sum(axis=1) + PR[:, m].sum(axis=1)
        d = 10 * np.log10(e + 1e-12)
        # 0.5 秒ずつの平均で揺れを見る（粒ごとの細かい揺れではなく、うねりの大きさ）
        k = int(0.5 * SR / HOP)
        dd = d[: len(d) // k * k].reshape(-1, k).mean(axis=1)
        flu.append(float(dd.std()))
        cor.append(float(np.real(CLR[:, m].sum()) / np.sqrt(PL[:, m].sum() * PR[:, m].sum() + 1e-20)))
    return flu, cor


def features(path):
    x = load(path)
    L, R = stft(x[:, 0]), stft(x[:, 1])
    PL, PR = np.abs(L) ** 2, np.abs(R) ** 2
    Pm = (PL + PR) / 2
    freqs = np.fft.rfftfreq(N_FFT, 1 / SR)
    centers, spec = third_octave(Pm, freqs)
    t50, t90 = tonality(Pm, freqs)
    flu, cor = octave_stats(PL, PR, L * np.conj(R), freqs)
    rms = float(10 * np.log10((x ** 2).mean() + 1e-12))
    return {
        "file": str(path), "seconds": len(x) / SR, "rms_db": rms,
        "crest_db": float(20 * np.log10(np.abs(x).max() + 1e-12) - rms),
        "centers": centers.tolist(), "spec_db": spec.tolist(),
        "tonal_p50": t50, "tonal_p90": t90,
        "grains": grains(x.mean(axis=1)),
        "fluct_db": flu, "corr": cor,
    }


# ---------- レポート（HTML + SVG） ----------
COL = {"AI": "#2f7fd1", "合成音": "#e0662f"}


def svg_lines(series, xs, xlabels, ymin, ymax, ylab, w=520, h=220):
    pl, pr, pt, pb = 44, 10, 10, 30
    X = lambda i: pl + (w - pl - pr) * i / (len(xs) - 1)
    Y = lambda v: pt + (h - pt - pb) * (ymax - max(ymin, min(ymax, v))) / (ymax - ymin)
    s = [f'<svg viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img" aria-label="{html.escape(ylab)}">']
    for k in range(6):
        v = ymin + (ymax - ymin) * k / 5
        s.append(f'<line x1="{pl}" x2="{w - pr}" y1="{Y(v):.1f}" y2="{Y(v):.1f}" stroke="#ddd"/>'
                 f'<text x="{pl - 4}" y="{Y(v) + 4:.1f}" font-size="10" text-anchor="end">{v:.0f}</text>')
    for i, lab in enumerate(xlabels):
        if lab:
            s.append(f'<text x="{X(i):.1f}" y="{h - 12}" font-size="10" text-anchor="middle">{lab}</text>')
    s.append(f'<text x="{pl}" y="{h - 1}" font-size="10">{html.escape(ylab)}</text>')
    for name, ys in series:
        pts = " ".join(f"{X(i):.1f},{Y(v):.1f}" for i, v in enumerate(ys))
        s.append(f'<polyline points="{pts}" fill="none" stroke="{COL[name]}" stroke-width="2"/>')
    s.append("</svg>")
    return "".join(s)


def fmt_hz(f):
    return f"{f / 1000:g}k" if f >= 1000 else f"{f:g}"


def report(pairs, out):
    rows, blocks = [], []
    for label, a, d in pairs:
        cen = a["centers"]
        xl = [fmt_hz(round(c, -1 if c < 1000 else -2)) if i % 3 == 1 else "" for i, c in enumerate(cen)]
        ol = [fmt_hz(f) for f in OCT]
        spec = svg_lines([("AI", a["spec_db"]), ("合成音", d["spec_db"])], cen, xl, -40, 0, "周波数の分布（dB, 1/3oct）")
        flu = svg_lines([("AI", a["fluct_db"]), ("合成音", d["fluct_db"])], OCT, ol, 0, 6, "ゆらぎ（dB, 0.5秒平均の標準偏差）", w=340)
        cor = svg_lines([("AI", [100 * c for c in a["corr"]]), ("合成音", [100 * c for c in d["corr"]])], OCT, ol, -20, 100, "左右の相関（%）", w=340)
        blocks.append(f"<section><h2>{html.escape(label)}</h2><div class='g'>{spec}{flu}{cor}</div></section>")
        for name, f in (("AI", a), ("合成音", d)):
            g = f["grains"]
            rows.append(f"<tr><td>{html.escape(label)}</td><td style='color:{COL[name]}'>{name}</td>"
                        f"<td>{f['rms_db']:.1f}</td><td>{f['crest_db']:.1f}</td><td>{f['tonal_p50']:.1f}</td><td>{f['tonal_p90']:.1f}</td>"
                        f"<td>{g['rate']:.1f}</td><td>{g['p50']:.1f}</td><td>{g['p90']:.1f}</td></tr>")
    doc = f"""<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>AI 素材と合成音の比較</title>
<style>body{{font:14px/1.5 sans-serif;margin:24px;color:#222}}table{{border-collapse:collapse}}td,th{{border:1px solid #ccc;padding:3px 8px;text-align:right}}
td:first-child,td:nth-child(2){{text-align:left}}.g{{display:flex;flex-wrap:wrap;gap:12px}}h2{{font-size:17px;margin:20px 0 6px}}</style></head><body>
<h1 style="font-size:20px">AI 素材と合成音の比較</h1>
<p><b style="color:{COL['AI']}">AI</b> と <b style="color:{COL['合成音']}">合成音</b>。音程感は数値が大きいほど、粒の音に音程のある響きが目立つ（ノイズだけなら 10 前後）。</p>
<table><tr><th>条件</th><th>音源</th><th>平均 dBFS</th><th>ピーク/平均 dB</th><th>音程感 中央</th><th>音程感 上位10%</th><th>粒/秒</th><th>粒の飛び出し 中央 dB</th><th>同 上位10% dB</th></tr>
{''.join(rows)}</table>
{''.join(blocks)}</body></html>"""
    Path(out).write_text(doc, encoding="utf-8")
    Path(out).with_suffix(".json").write_text(json.dumps([{"label": l, "ai": a, "dsp": d} for l, a, d in pairs], ensure_ascii=False, indent=1), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--pair", nargs=3, action="append", metavar=("LABEL", "AI_WAV", "DSP_WAV"), required=True)
    a = ap.parse_args()
    pairs = [(lab, features(ai), features(dsp)) for lab, ai, dsp in a.pair]
    report(pairs, a.out)
    for lab, ai, dsp in pairs:
        print(f"{lab}: 音程感 AI {ai['tonal_p50']:.1f}/{ai['tonal_p90']:.1f}  合成音 {dsp['tonal_p50']:.1f}/{dsp['tonal_p90']:.1f}  "
              f"粒/秒 AI {ai['grains']['rate']:.0f} 合成音 {dsp['grains']['rate']:.0f}")
    print("wrote", a.out)


if __name__ == "__main__":
    main()
