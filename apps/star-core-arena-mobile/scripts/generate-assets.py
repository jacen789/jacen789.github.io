#!/usr/bin/env python3
"""Generate Orbital Titanium icons and splash screens for Star Core Arena."""

from __future__ import annotations

import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ASSETS_DIR = Path(__file__).resolve().parent.parent / "assets"
ASSETS_DIR.mkdir(parents=True, exist_ok=True)

BG_DARK = (7, 12, 20, 255)
PANEL_DARK = (16, 25, 41, 255)
CYAN = (56, 189, 248, 255)
CYAN_SOFT = (125, 211, 252, 255)
BRASS = (226, 168, 75, 255)
BRASS_BRIGHT = (240, 196, 116, 255)
INK_SLATE = (148, 163, 184, 72)


def hex_points(cx: float, cy: float, radius: float, rot_deg: float = -90.0) -> list[tuple[float, float]]:
    pts = []
    for i in range(6):
        ang = math.radians(rot_deg + i * 60.0)
        pts.append((cx + math.cos(ang) * radius, cy + math.sin(ang) * radius))
    return pts


def create_radial_backdrop(size: int) -> Image.Image:
    base = Image.new("RGBA", (size, size), BG_DARK)
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(glow)

    # Subtle cyan top-left & brass bottom-right radial aura
    r1 = int(size * 0.56)
    draw.ellipse((int(size * 0.08) - r1, int(size * 0.14) - r1, int(size * 0.08) + r1, int(size * 0.14) + r1), fill=(56, 189, 248, 44))
    r2 = int(size * 0.52)
    draw.ellipse((int(size * 0.92) - r2, int(size * 0.88) - r2, int(size * 0.92) + r2, int(size * 0.88) + r2), fill=(226, 168, 75, 42))

    glow = glow.filter(ImageFilter.GaussianBlur(radius=max(12, size // 6)))
    return Image.alpha_composite(base, glow)


def draw_star_core_emblem(canvas: Image.Image, center: tuple[float, float], scale_radius: float) -> Image.Image:
    cx, cy = center
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    glow_layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))

    gd = ImageDraw.Draw(glow_layer)
    outer_pts = hex_points(cx, cy, scale_radius)
    gd.polygon(outer_pts, outline=(56, 189, 248, 140), width=max(4, int(scale_radius * 0.14)))
    gd.ellipse(
        (cx - scale_radius * 0.34, cy - scale_radius * 0.34, cx + scale_radius * 0.34, cy + scale_radius * 0.34),
        fill=(226, 168, 75, 110),
    )
    glow_layer = glow_layer.filter(ImageFilter.GaussianBlur(radius=max(4, int(scale_radius * 0.1))))

    draw = ImageDraw.Draw(layer)

    # Outer tactical ring ticks
    ring_r = scale_radius * 1.15
    ring_w = max(2, int(scale_radius * 0.045))
    draw.arc((cx - ring_r, cy - ring_r, cx + ring_r, cy + ring_r), start=-35, end=25, fill=CYAN_SOFT, width=ring_w)
    draw.arc((cx - ring_r, cy - ring_r, cx + ring_r, cy + ring_r), start=145, end=205, fill=BRASS_BRIGHT, width=ring_w)

    # Outer Titanium Hex Shield
    draw.polygon(outer_pts, fill=(12, 20, 34, 242), outline=CYAN, width=max(4, int(scale_radius * 0.085)))

    # Mid Brass Hex Frame
    mid_pts = hex_points(cx, cy, scale_radius * 0.72)
    draw.polygon(mid_pts, fill=PANEL_DARK, outline=BRASS, width=max(3, int(scale_radius * 0.065)))

    # Crosshair guide lines inside inner frame
    line_w = max(2, int(scale_radius * 0.032))
    for i in range(0, 6, 2):
        p_a = mid_pts[i]
        p_b = mid_pts[(i + 3) % 6]
        draw.line([p_a, p_b], fill=INK_SLATE, width=line_w)

    # Inner Star Core Hexagon + Luminous Center
    core_pts = hex_points(cx, cy, scale_radius * 0.36)
    draw.polygon(core_pts, fill=(14, 34, 56, 255), outline=CYAN_SOFT, width=max(2, int(scale_radius * 0.045)))

    dot_r = scale_radius * 0.17
    draw.ellipse((cx - dot_r, cy - dot_r, cx + dot_r, cy + dot_r), fill=BRASS_BRIGHT)
    inner_dot = scale_radius * 0.075
    draw.ellipse((cx - inner_dot, cy - inner_dot, cx + inner_dot, cy + inner_dot), fill=(255, 251, 235, 255))

    out = Image.alpha_composite(canvas, glow_layer)
    return Image.alpha_composite(out, layer)


def render_supersampled(size: int, supersample: int, draw_fn) -> Image.Image:
    big = size * supersample
    img = draw_fn(big)
    return img.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    # 1. icon-background.png (1024x1024)
    bg_icon = render_supersampled(1024, 2, create_radial_backdrop)
    bg_icon.save(ASSETS_DIR / "icon-background.png", format="PNG")

    # 2. icon-foreground.png (1024x1024 transparent, emblem inside Android adaptive safe zone ~62%)
    fg_icon = render_supersampled(
        1024,
        4,
        lambda s: draw_star_core_emblem(Image.new("RGBA", (s, s), (0, 0, 0, 0)), (s * 0.5, s * 0.5), s * 0.255),
    )
    fg_icon.save(ASSETS_DIR / "icon-foreground.png", format="PNG")

    # 3. icon-only.png (1024x1024 full icon for iOS & fallback)
    only_icon = render_supersampled(
        1024,
        4,
        lambda s: draw_star_core_emblem(create_radial_backdrop(s), (s * 0.5, s * 0.5), s * 0.34),
    )
    only_icon.save(ASSETS_DIR / "icon-only.png", format="PNG")

    # 4. splash.png & splash-dark.png (2732x2732)
    splash = render_supersampled(
        2732,
        2,
        lambda s: draw_star_core_emblem(create_radial_backdrop(s), (s * 0.5, s * 0.5), s * 0.145),
    )
    splash.save(ASSETS_DIR / "splash.png", format="PNG")
    splash.save(ASSETS_DIR / "splash-dark.png", format="PNG")

    print(f"Generated mobile assets in {ASSETS_DIR}")


if __name__ == "__main__":
    main()
