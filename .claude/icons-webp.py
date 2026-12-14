"""Painted icons to WebP (play-test round 15).

The game loads src/assets/icons/<category>/<id>.webp (src/ui/iconFiles.ts). The source PNGs live in
art/icons-png/<category>/<id>.png and are not bundled.

Run from anywhere:  python .claude/icons-webp.py [--force]

1. Any PNG found in src/assets/icons/<category>/ (a freshly painted icon) moves to art/icons-png/<category>/.
2. Every PNG in art/icons-png/ without a WebP, or newer than its WebP (or all with --force), is encoded:
   - larger than 128 px: scaled down to 128 by 128 first (the game size);
   - MONO icons (flat white silhouettes used as CSS masks: badges, roles, markers, states): lossless, so the
     mask edges stay exact;
   - painted icons: lossy, quality 90, alpha kept lossless. When the lossy file drifts too far from the PNG
     (PSNR under 30 dB over a dark backdrop, fine red and white detail such as a crest), lossless instead.
3. Prints the sizes before and after.

Needs Python 3 with Pillow (WebP support) and numpy.
"""

from __future__ import annotations

import io
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
GAME = ROOT / 'src' / 'assets' / 'icons'
ART = ROOT / 'art' / 'icons-png'
SIZE = 128
LOSSY = dict(quality=90, method=6, alpha_quality=100)
LOSSLESS = dict(lossless=True, quality=100, method=6, exact=False)
MIN_PSNR = 30.0


def is_mono(a: np.ndarray) -> bool:
    """A flat white silhouette: nearly every visible pixel is near white."""
    seen = a[..., 3] > 16
    if not seen.any():
        return False
    white = a[..., :3].min(axis=-1) >= 200
    return (white & seen).sum() / seen.sum() > 0.98


def over_dark(a: np.ndarray) -> np.ndarray:
    f = a.astype(np.float64)
    al = f[..., 3:] / 255.0
    return f[..., :3] * al + np.array([40.0, 44.0, 50.0]) * (1.0 - al)


def psnr(x: np.ndarray, y: np.ndarray) -> float:
    mse = float(((x - y) ** 2).mean())
    return 99.0 if mse == 0 else 10.0 * np.log10(255.0**2 / mse)


def encode(im: Image.Image, opts: dict) -> bytes:
    buf = io.BytesIO()
    im.save(buf, 'WEBP', **opts)
    return buf.getvalue()


def convert(job: tuple[str, str]) -> tuple[str, int, int, str]:
    src, dst = Path(job[0]), Path(job[1])
    im = Image.open(src).convert('RGBA')
    if im.width > SIZE or im.height > SIZE:
        im.thumbnail((SIZE, SIZE), Image.LANCZOS)
    a = np.asarray(im)
    if is_mono(a):
        data, kind = encode(im, LOSSLESS), 'mono lossless'
    else:
        data, kind = encode(im, LOSSY), 'lossy'
        back = np.asarray(Image.open(io.BytesIO(data)).convert('RGBA'))
        if psnr(over_dark(a), over_dark(back)) < MIN_PSNR:
            data, kind = encode(im, LOSSLESS), 'lossless (detail)'
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(data)
    return str(dst), src.stat().st_size, len(data), kind


def main() -> None:
    force = '--force' in sys.argv
    moved = 0
    for png in sorted(GAME.glob('*/*.png')):
        target = ART / png.parent.name / png.name
        target.parent.mkdir(parents=True, exist_ok=True)
        os.replace(png, target)
        os.utime(target)
        moved += 1
    jobs: list[tuple[str, str]] = []
    for png in sorted(ART.glob('*/*.png')):
        webp = GAME / png.parent.name / (png.stem + '.webp')
        if force or not webp.exists() or webp.stat().st_mtime < png.stat().st_mtime:
            jobs.append((str(png), str(webp)))
    print(f'moved {moved} PNG(s) to {ART.relative_to(ROOT)}; converting {len(jobs)}')
    kinds: dict[str, int] = {}
    before = after = 0
    with ProcessPoolExecutor() as pool:
        for _dst, a, b, kind in pool.map(convert, jobs, chunksize=8):
            before += a
            after += b
            kinds[kind] = kinds.get(kind, 0) + 1
    if jobs:
        print(f'PNG {before / 1024:.0f} KB -> WebP {after / 1024:.0f} KB ({100 * after / max(1, before):.0f}%)', kinds)
    total = sum(p.stat().st_size for p in GAME.glob('*/*.webp'))
    print(f'src/assets/icons: {len(list(GAME.glob("*/*.webp")))} WebP files, {total / 1024:.0f} KB')


if __name__ == '__main__':
    main()
