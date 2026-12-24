#!/usr/bin/env python3
"""生成智办 AI 的 PNG 图标（品牌 SVG 的栅格版本）。"""

from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "public" / "assets"
SIZES = (16, 32, 64, 80, 128)
SCALE = 4
BASE = 256 * SCALE


def rounded_mask(size: int, radius: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    return mask


def make_master() -> Image.Image:
    # 对角渐变背景
    gradient = Image.new("RGB", (BASE, BASE))
    pixels = gradient.load()
    start = (31, 86, 73)
    end = (12, 45, 37)
    for y in range(BASE):
        for x in range(BASE):
            t = (x + y) / (2 * BASE)
            pixels[x, y] = tuple(round(start[i] * (1 - t) + end[i] * t) for i in range(3))

    canvas = Image.new("RGBA", (BASE, BASE), (0, 0, 0, 0))
    canvas.paste(gradient, (0, 0), rounded_mask(BASE, round(BASE * 0.29)))
    draw = ImageDraw.Draw(canvas)

    # 文档线条
    line_color = (255, 249, 236, 255)
    line_width = round(BASE * 0.062)
    for y, x1, x2 in [(0.31, 0.24, 0.64), (0.46, 0.24, 0.55), (0.61, 0.24, 0.47)]:
        cy = round(BASE * y)
        draw.rounded_rectangle(
            (round(BASE * x1), cy - line_width // 2, round(BASE * x2), cy + line_width // 2),
            radius=line_width // 2,
            fill=line_color,
        )
    # 金色四角星
    cx, cy, outer, inner = BASE * 0.735, BASE * 0.305, BASE * 0.145, BASE * 0.045
    spark = [
        (cx, cy - outer),
        (cx + inner, cy - inner),
        (cx + outer, cy),
        (cx + inner, cy + inner),
        (cx, cy + outer),
        (cx - inner, cy + inner),
        (cx - outer, cy),
        (cx - inner, cy - inner),
    ]
    draw.polygon(spark, fill=(232, 187, 108, 255))
    return canvas


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    master = make_master()
    for size in SIZES:
        icon = master.resize((size, size), Image.Resampling.LANCZOS)
        icon.save(OUT_DIR / f"icon-{size}.png", optimize=True)
    master.resize((256, 256), Image.Resampling.LANCZOS).save(OUT_DIR / "icon.png", optimize=True)
    print(f"Generated icons in {OUT_DIR}")


if __name__ == "__main__":
    main()
