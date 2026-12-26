"""生成した環境音を継ぎ目なくループする素材にする処理。

音声は numpy 配列 (samples, channels), float32, -1..1 を前提とする。
"""

import numpy as np


def crossfade_loop(x: np.ndarray, sr: int, loop_seconds: float, fade_seconds: float = 4.0) -> np.ndarray:
    """loop_seconds + fade_seconds 以上の長さの x から、loop_seconds 秒のループ素材を作る。

    末尾のはみ出し部分 x[L:L+F] を、先頭 x[0:F] に等パワーで重ねる。
    ループの終わり x[L-1] の次は先頭 out[0] ≒ x[L] なので、つなぎ目で波形が連続する。
    """
    L = int(round(loop_seconds * sr))
    F = int(round(fade_seconds * sr))
    if x.shape[0] < L + F:
        raise ValueError(f"need {(L + F) / sr:.1f}s of audio, got {x.shape[0] / sr:.1f}s")
    out = x[:L].copy()
    t = np.linspace(0.0, 1.0, F, endpoint=False, dtype=np.float32)[:, None]
    fade_in = np.sin(t * np.pi / 2)  # 等パワー（無相関なノイズ系の音で音量が落ち込まない）
    fade_out = np.cos(t * np.pi / 2)
    out[:F] = x[L : L + F] * fade_out + x[:F] * fade_in
    return out


def rotate_half(x: np.ndarray) -> tuple[np.ndarray, int]:
    """前半と後半を入れ替える。元の終わり→始まりの継ぎ目が中央に来る。

    戻り値の配列は、末尾→先頭が元の音声の連続した部分なので、そのままループできる。
    中央の継ぎ目（戻り値2つ目のサンプル位置）はインペイントで作り直す。
    """
    h = x.shape[0] // 2
    return np.concatenate([x[h:], x[:h]], axis=0), x.shape[0] - h


def soft_limit(x: np.ndarray, knee: float = 0.7, ceiling: float = 0.98) -> np.ndarray:
    """knee を超える部分だけを tanh でなめらかに丸め、ceiling を超えないようにする。"""
    a = np.abs(x)
    over = a > knee
    room = ceiling - knee
    y = x.copy()
    y[over] = np.sign(x[over]) * (knee + room * np.tanh((a[over] - knee) / room))
    return y


def normalize_rms(
    x: np.ndarray, target_dbfs: float = -20.0, max_peak_squash_db: float = 9.0, ceiling: float = 0.98
) -> np.ndarray:
    """素材ごとの平均音量をそろえる（ミキサーの音量スライダーの意味を一定にするため）。

    焚き火のパチッのような瞬間的なピークが大きい音は、ピークに合わせて全体を下げると
    平均音量が上がらない。そこでピークを最大 max_peak_squash_db まで soft_limit で丸めて
    目標の平均音量に近づける。それでも足りない分は全体を下げる。
    """
    x = x.astype(np.float32)
    rms = float(np.sqrt(np.mean(x.astype(np.float64) ** 2)) + 1e-12)
    g = 10 ** (target_dbfs / 20) / rms
    peak = float(np.max(np.abs(x)) * g)
    allowed = ceiling * 10 ** (max_peak_squash_db / 20)
    if peak > allowed:
        g *= allowed / peak
    return soft_limit(x * g, ceiling=ceiling).astype(np.float32)


def seam_jump(x: np.ndarray, sr: int, ms: float = 20.0) -> float:
    """ループのつなぎ目（末尾→先頭）での音量の急変を dB で返す。確認用。"""
    n = int(sr * ms / 1000)
    tail = np.sqrt(np.mean(x[-n:] ** 2) + 1e-12)
    head = np.sqrt(np.mean(x[:n] ** 2) + 1e-12)
    return float(20 * np.log10(head / tail))
