"""sfx.py — sound effects made from maths, so there are no audio files to download or license.

The video engine records (time, name, gain) events while it renders; mix() turns them into a WAV file.
Everything is seeded, so the same script always sounds the same.
"""
import wave
import numpy as np

SR = 48000


def _env(n, attack, decay):
    t = np.arange(n) / SR
    return np.minimum(t / max(attack, 1e-4), 1.0) * np.exp(-t / max(decay, 1e-4))


def _noise(n, rng):
    return rng.standard_normal(n)


def _lowpass(x, width):
    k = np.ones(max(int(width), 1)) / max(int(width), 1)
    return np.convolve(x, k, mode='same')


def _highpass(x, width):
    return x - _lowpass(x, width)


def key(rng, soft=False):
    """A mechanical key tap: a tiny click on top of a short, dull thud."""
    n = int(SR * 0.09)
    t = np.arange(n) / SR
    f = rng.uniform(150, 210) * (0.8 if soft else 1)
    thud = np.sin(2 * np.pi * f * t) * _env(n, 0.0008, 0.018)
    click = _highpass(_noise(n, rng), 12) * _env(n, 0.0002, 0.0035)
    return (0.55 * thud + 0.6 * click) * (0.65 if soft else 1.0)


def enter(rng):
    n = int(SR * 0.14)
    t = np.arange(n) / SR
    thud = np.sin(2 * np.pi * 120 * t) * _env(n, 0.001, 0.04)
    click = _highpass(_noise(n, rng), 10) * _env(n, 0.0002, 0.006)
    return 0.8 * thud + 0.7 * click


def click(rng):
    """Mouse click: a down tick, then a quieter up tick."""
    n = int(SR * 0.16)
    out = np.zeros(n)
    for at, g in ((0.0, 1.0), (0.07, 0.6)):
        m = int(SR * 0.025)
        tick = _highpass(_noise(m, rng), 6) * _env(m, 0.0001, 0.004)
        thump = np.sin(2 * np.pi * 900 * np.arange(m) / SR) * _env(m, 0.0001, 0.003)
        i = int(at * SR)
        out[i:i + m] += g * (0.7 * tick + 0.5 * thump)
    return out


def pop(rng):
    """Soft rising pop for a caption appearing."""
    n = int(SR * 0.16)
    t = np.arange(n) / SR
    f = 380 + 700 * (1 - np.exp(-t / 0.03))
    return 0.5 * np.sin(2 * np.pi * np.cumsum(f) / SR) * _env(n, 0.002, 0.05)


def whoosh(rng):
    """Soft, clean glide for cuts and camera moves: two sine partials sliding up, no noise (noise sounds like scraping)."""
    n = int(SR * 0.38)
    t = np.arange(n) / SR
    p = t / 0.38
    f = 260 * (2.6 ** (p ** 0.8))                     # about 260 Hz up to 680 Hz, quick then easing
    ph = 2 * np.pi * np.cumsum(f) / SR
    y = np.sin(ph) + 0.28 * np.sin(2 * ph) + 0.12 * np.sin(3 * ph)
    env = np.sin(np.pi * np.clip(p, 0, 1)) ** 2.2
    return 0.26 * y * env


def chime(rng):
    """Two-note success chime."""
    n = int(SR * 0.9)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for at, f in ((0.0, 880.0), (0.11, 1318.5)):
        i = int(at * SR)
        m = n - i
        tt = np.arange(m) / SR
        out[i:] += (np.sin(2 * np.pi * f * tt) + 0.3 * np.sin(2 * np.pi * 2 * f * tt)) * _env(m, 0.003, 0.28)
    return 0.35 * out


def tick(rng):
    n = int(SR * 0.03)
    return 0.4 * _highpass(_noise(n, rng), 8) * _env(n, 0.0001, 0.005)


def swish(rng):
    """Light, bright two-note rise for highlighting or changing something."""
    n = int(SR * 0.22)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for at, f in ((0.0, 740.0), (0.07, 988.0)):
        i = int(at * SR)
        tt = np.arange(n - i) / SR
        out[i:] += np.sin(2 * np.pi * f * tt) * _env(n - i, 0.004, 0.07)
    return 0.22 * out


SOUNDS = {
    'key': lambda r: key(r), 'space': lambda r: key(r, soft=True), 'enter': enter, 'click': click,
    'pop': pop, 'whoosh': whoosh, 'chime': chime, 'tick': tick, 'swish': swish,
}


def mix(events, duration, path, seed=7):
    """events: [(seconds, name, gain)] -> mono-as-stereo 16-bit WAV at `path`. Returns True when written."""
    rng = np.random.default_rng(seed)
    total = int((duration + 1.2) * SR)
    buf = np.zeros(total)
    for at, name, gain in events:
        snd = SOUNDS[name](rng) * gain
        i = int(at * SR)
        if i >= total:
            continue
        j = min(total, i + len(snd))
        buf[i:j] += snd[:j - i]
    peak = np.max(np.abs(buf)) or 1.0
    buf = np.tanh(buf / max(peak, 1e-9) * 1.4) * 0.8           # gentle limiter, nothing clips
    pcm = (buf * 32767).astype('<i2')
    stereo = np.repeat(pcm[:, None], 2, axis=1)
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(stereo.tobytes())
    return True
