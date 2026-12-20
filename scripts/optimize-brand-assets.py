"""Recompress AXION brand PNGs and derive small WebP versions for the UI.

Run from the repository root: python scripts/optimize-brand-assets.py
Keeps the original PNG files (Tauri icons and docs use them) and writes:
  - axion-logo.webp, axion-mark.webp  (used by the React shell; much smaller)
  - optimized PNGs in place (lossless, same pixels)
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image

BRAND = Path(__file__).resolve().parents[1] / "desktop" / "src" / "assets" / "brand"


def main() -> None:
    logo = BRAND / "axion-logo.png"
    mark = BRAND / "axion-mark.png"
    for source, target, quality in ((logo, BRAND / "axion-logo.webp", 88), (mark, BRAND / "axion-mark.webp", 90)):
        with Image.open(source) as image:
            rgba = image.convert("RGBA")
            # WebP keeps alpha and stays sharp at the small sizes the UI renders.
            rgba.save(target, "WEBP", quality=quality, method=6)
            rgba.save(source, "PNG", optimize=True)
            print(f"{source.name}: PNG {source.stat().st_size // 1024} KB -> WebP {target.stat().st_size // 1024} KB")
    for extra in ("axion-app-icon.png",):
        path = BRAND / extra
        if path.exists():
            with Image.open(path) as image:
                image.save(path, "PNG", optimize=True)
            print(f"{extra}: PNG {path.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
