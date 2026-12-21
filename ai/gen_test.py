"""Stable Audio 3 small-sfx を CPU で動かし、環境音の生成速度と品質を確かめるテスト。

使い方（Stable Audio 3 の仮想環境の Python で実行）:
    python gen_test.py --layers rain waves fire --duration 60
"""

import argparse
import os
import time
from pathlib import Path

import netfix  # noqa: F401  (huggingface_hub より先に読み込む)

import soundfile as sf
import torch

from layers import BY_ID, build_prompt, default_gen
from looping import crossfade_loop, normalize_rms, seam_jump
from stable_audio_3 import StableAudioModel

OUT_DIR = Path(os.environ.get("NATURE_SOUND_OUT", Path(__file__).resolve().parent / "out"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--layers", nargs="+", default=["rain", "waves", "fire"], choices=list(BY_ID))
    ap.add_argument("--duration", type=float, default=60, help="ループ素材の長さ（秒）")
    ap.add_argument("--fade", type=float, default=4, help="ループ用クロスフェードの長さ（秒）")
    ap.add_argument("--steps", type=int, default=8)
    ap.add_argument("--seed", type=int, default=1234)
    args = ap.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    print(f"torch {torch.__version__}, threads={torch.get_num_threads()}", flush=True)

    t = time.perf_counter()
    model = StableAudioModel.from_pretrained("small-sfx", device="cpu")
    sr = model.model.sample_rate
    print(f"model loaded in {time.perf_counter() - t:.1f}s (sample_rate={sr})", flush=True)

    gen_seconds = args.duration + args.fade
    for name in args.layers:
        prompt = build_prompt(name, default_gen(name))
        print(f"[{name}] {prompt}", flush=True)
        t = time.perf_counter()
        audio = model.generate(prompt=prompt, duration=gen_seconds, steps=args.steps, seed=args.seed)
        dt = time.perf_counter() - t
        raw = audio[0].cpu().numpy().T.astype("float32")  # (samples, channels)
        sf.write(OUT_DIR / f"test_{name}_raw.wav", raw, sr, subtype="PCM_16")
        loop = normalize_rms(crossfade_loop(raw, sr, args.duration, args.fade))
        path = OUT_DIR / f"test_{name}_loop{int(args.duration)}s.wav"
        sf.write(path, loop, sr, subtype="PCM_16")
        print(
            f"[{name}] {raw.shape[0] / sr:.1f}s x {raw.shape[1]}ch generated in {dt:.1f}s "
            f"(x{(raw.shape[0] / sr) / dt:.2f} realtime); seam jump {seam_jump(loop, sr):+.1f} dB -> {path}",
            flush=True,
        )


if __name__ == "__main__":
    main()
