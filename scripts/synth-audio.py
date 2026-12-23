import json
import math
import random
import struct
import sys
import wave

def clamp(v, lo=-0.98, hi=0.98):
    return lo if v < lo else (hi if v > hi else v)

def synthesize(events_path, duration_sec, out_wav):
    sr = 44100
    n_samples = int(sr * duration_sec)
    left = [0.0] * n_samples
    right = [0.0] * n_samples

    with open(events_path, 'r', encoding='utf-8') as f:
        meta = json.load(f)

    events = meta.get('audioEvents', [])
    offset = float(meta.get('recordStartOffsetSec', 0.0))

    # 1. Continuous high-altitude wind bed (filtered pink-ish noise with slow gust modulation)
    rng = random.Random(42)
    lp_l = 0.0
    lp_r = 0.0
    for i in range(n_samples):
        t = i / sr
        gust = 0.55 + 0.35 * math.sin(2 * math.pi * 0.13 * t) + 0.15 * math.sin(2 * math.pi * 0.31 * t)
        # Boost wind slightly around 18s-32s storm/collapse climax
        storm_boost = 1.0 + 0.85 * math.exp(-((t - 25.0) ** 2) / 55.0)
        w_l = rng.uniform(-1.0, 1.0)
        w_r = rng.uniform(-1.0, 1.0)
        lp_l = lp_l * 0.965 + w_l * 0.035
        lp_r = lp_r * 0.965 + w_r * 0.035
        amp = 0.14 * gust * storm_boost
        left[i] += lp_l * amp * 2.2
        right[i] += lp_r * amp * 2.2

    def add_build(t0, intensity):
        start = int(t0 * sr)
        dur = int(0.32 * sr)
        for k in range(dur):
            idx = start + k
            if 0 <= idx < n_samples:
                tk = k / sr
                env = math.exp(-tk * 11.0) * 0.36 * intensity
                freq = 145.0 * math.exp(-tk * 4.5) + 42.0
                val = math.sin(2 * math.pi * freq * tk) * env
                left[idx] += val
                right[idx] += val

    def add_mine(t0, intensity):
        start = int(t0 * sr)
        dur = int(0.55 * sr)
        for k in range(dur):
            idx = start + k
            if 0 <= idx < n_samples:
                tk = k / sr
                env = math.exp(-tk * 6.5) * 0.22 * intensity
                val = (
                    math.sin(2 * math.pi * 660 * tk) * 0.6
                    + math.sin(2 * math.pi * 990 * tk) * 0.35
                    + math.sin(2 * math.pi * 1320 * tk) * 0.2
                ) * env
                left[idx] += val * 0.95
                right[idx] += val * 1.05

    def add_creak(t0, intensity):
        start = int(t0 * sr)
        dur = int(0.45 * sr)
        for k in range(dur):
            idx = start + k
            if 0 <= idx < n_samples:
                tk = k / sr
                env = math.sin(math.pi * k / dur) * 0.16 * intensity
                freq = 195.0 - 45.0 * (k / dur) + 12.0 * math.sin(2 * math.pi * 18 * tk)
                val = (math.sin(2 * math.pi * freq * tk) + 0.45 * math.sin(2 * math.pi * freq * 2.7 * tk)) * env
                left[idx] += val * 1.1
                right[idx] += val * 0.85

    def add_chain_snap(t0, intensity):
        start = int(t0 * sr)
        dur = int(0.42 * sr)
        for k in range(dur):
            idx = start + k
            if 0 <= idx < n_samples:
                tk = k / sr
                whip_env = math.exp(-tk * 16.0) * 0.55 * intensity
                freq = 1150.0 * math.exp(-tk * 10.0) + 130.0
                clang = math.sin(2 * math.pi * freq * tk) + 0.6 * math.sin(2 * math.pi * 1780 * tk) * math.exp(-tk * 18)
                crack = rng.uniform(-1, 1) * math.exp(-tk * 45.0) * 0.65
                val = (clang * whip_env + crack)
                left[idx] += val * 1.05
                right[idx] += val * 0.95

    def add_collapse(t0, intensity):
        start = int(t0 * sr)
        dur = int(3.8 * sr)
        lp = 0.0
        for k in range(dur):
            idx = start + k
            if 0 <= idx < n_samples:
                tk = k / sr
                # Deep sub-bass tectonic shear
                sub_env = math.exp(-tk * 1.05) * 0.62 * intensity
                sub_freq = 86.0 * math.exp(-tk * 0.8) + 26.0
                sub = math.sin(2 * math.pi * sub_freq * tk) * sub_env
                # Cascading rock avalanche rumble
                noise = rng.uniform(-1.0, 1.0)
                lp = lp * 0.92 + noise * 0.08
                rumble_env = (1.0 - math.exp(-tk * 8.0)) * math.exp(-tk * 0.85) * 0.58 * intensity
                crackle = rng.uniform(-1.0, 1.0) * math.exp(-tk * 6.5) * 0.22
                val = sub + lp * rumble_env * 2.4 + crackle
                left[idx] += val * 1.0
                right[idx] += val * 0.98

    def add_horn(t0, intensity):
        start = int(t0 * sr)
        dur = int(1.1 * sr)
        for k in range(dur):
            idx = start + k
            if 0 <= idx < n_samples:
                tk = k / sr
                env = min(1.0, tk / 0.14) * math.exp(-max(0.0, tk - 0.35) * 3.0) * 0.22 * intensity
                val = (
                    math.sin(2 * math.pi * 164.8 * tk) * 0.65
                    + math.sin(2 * math.pi * 329.6 * tk) * 0.28
                    + math.sin(2 * math.pi * 246.9 * tk) * 0.22
                ) * env
                left[idx] += val
                right[idx] += val

    for ev in events:
        t_ev = float(ev.get('t', 0.0)) + offset
        etype = ev.get('type', '')
        inten = float(ev.get('intensity', 1.0))
        if etype == 'build':
            add_build(t_ev, inten)
        elif etype == 'mine':
            add_mine(t_ev, inten)
        elif etype == 'creak':
            add_creak(t_ev, inten)
        elif etype == 'chain_snap':
            add_chain_snap(t_ev, inten)
        elif etype == 'collapse_shear':
            add_collapse(t_ev, inten)
        elif etype == 'airship_horn':
            add_horn(t_ev, inten)
        elif etype == 'thunder':
            add_collapse(t_ev, inten * 0.65)

    # Write 16-bit stereo WAV
    with wave.open(out_wav, 'w') as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        frames = bytearray(n_samples * 4)
        for i in range(n_samples):
            l_i = int(clamp(left[i]) * 32767)
            r_i = int(clamp(right[i]) * 32767)
            struct.pack_into('<hh', frames, i * 4, l_i, r_i)
        wf.writeframes(frames)

if __name__ == '__main__':
    synthesize(sys.argv[1], float(sys.argv[2]), sys.argv[3])
