#!/usr/bin/env python3
"""Generate Kernova Slides logo, wordmark, and icon assets without dependencies."""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "frontend" / "public"

PALETTES = {
    "dark": {
        "background": ("#080b11", "#18202c"),
        "start": "#28a58c",
        "end": "#72e8d2",
        "text": "#f4f3ef",
    },
    "light": {
        "background": ("#fffdf8", "#edf1ee"),
        "start": "#137c72",
        "end": "#3fbba8",
        "text": "#10161b",
    },
}


def point(radius: float, angle: float) -> tuple[float, float]:
    x = radius * math.cos(angle)
    y = radius * math.sin(angle)
    # Projection of z = r². The positive-y half is the visible front shell.
    px = 128 + x * 104 + y * 7
    py = 102 + y * 47 + radius * radius * 34
    return px, py


def surface_color(radius: float, angle: float, theme: str) -> tuple[int, int, int]:
    deep = (6, 47, 50)
    teal = (21, 151, 135)
    blue = (23, 91, 139)
    green = (68, 190, 143)
    base = blend(deep, teal, min(1.0, radius * 1.08))
    side_light = max(0.0, math.sin(angle)) * (0.08 + 0.16 * radius)
    base = blend(base, green, side_light)
    base = blend(base, blue, max(0.0, -math.cos(angle)) * 0.5 * radius)
    if theme == "light":
        base = blend(base, (166, 235, 214), 0.16)
    return base


def rgb_hex(color: tuple[int, int, int]) -> str:
    return "#" + "".join(f"{channel:02x}" for channel in color)


def surface_cells(theme: str) -> list[str]:
    cells: list[str] = []
    ring_count = 14
    segment_count = 48
    for ring in range(ring_count):
        inner = ring / ring_count
        outer = (ring + 1) / ring_count
        for segment in range(segment_count):
            start = segment / segment_count * math.tau
            end = (segment + 1) / segment_count * math.tau
            corners = [
                point(inner, start),
                point(outer, start),
                point(outer, end),
                point(inner, end),
            ]
            color = surface_color((inner + outer) / 2, (start + end) / 2, theme)
            cells.append(
                '<polygon points="'
                + " ".join(f"{x:.2f},{y:.2f}" for x, y in corners)
                + f'" fill="{rgb_hex(color)}" />'
            )
    return cells


def front_shell() -> str:
    rim = [point(1, step / 36 * math.pi) for step in range(37)]
    lower = [(x * 0.94 + 128 * 0.06, y + 17 + 9 * (y - 102) / 81) for x, y in rim]
    points = rim + list(reversed(lower))
    return '<polygon points="' + " ".join(
        f"{x:.2f},{y:.2f}" for x, y in points
    ) + '" fill="url(#shell)" />'


def front_lip_paths() -> str:
    points = [point(1, step / 72 * math.pi) for step in range(73)]
    return '<polyline points="' + " ".join(
        f"{x:.2f},{y:.2f}" for x, y in points
    ) + '" />'


def mesh_paths() -> list[str]:
    paths: list[str] = []
    for ring in range(2, 14):
        radius = ring / 13
        coordinates = [point(radius, step / 95 * math.tau) for step in range(96)]
        paths.append(
            '<polyline points="'
            + " ".join(f"{x:.2f},{y:.2f}" for x, y in coordinates)
            + '" />'
        )
    for meridian in range(24):
        angle = meridian / 24 * math.tau
        coordinates = [point(step / 13, angle) for step in range(14)]
        paths.append(
            '<polyline points="'
            + " ".join(f"{x:.2f},{y:.2f}" for x, y in coordinates)
            + '" />'
        )
    return paths


def svg(mark_only: bool, theme: str) -> str:
    palette = PALETTES[theme]
    bg0, bg1 = palette["background"]
    width = 256 if mark_only else 780
    viewbox = f"0 0 {width} 256"
    wordmark = ""
    if not mark_only:
        wordmark = f"""
  <text x="292" y="153" fill="none" stroke="{palette['text']}" stroke-width="1.65"
        paint-order="stroke fill" font-family="'Inter Display', Inter, sans-serif"
        font-size="72" font-weight="650" letter-spacing="-3">Kernova Slides</text>
"""
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="256" viewBox="{viewbox}" role="img" aria-label="Kernova Slides">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="{bg0}"/>
      <stop offset="1" stop-color="{bg1}"/>
    </linearGradient>
    <linearGradient id="shell" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="#22a991"/>
      <stop offset=".5" stop-color="#176a80"/>
      <stop offset="1" stop-color="#082f48"/>
    </linearGradient>
  </defs>
  <rect width="{width}" height="256" rx="52" fill="url(#bg)"/>
  {front_shell()}
  <g stroke="#9debd7" stroke-opacity=".12" stroke-width=".35">
    {''.join(surface_cells(theme))}
  </g>
  <g fill="none" stroke="{palette['end']}" stroke-width="4.5" stroke-linecap="round">
    {front_lip_paths()}
  </g>
  <g fill="none" stroke="{palette['start']}" stroke-width=".9" opacity=".58">
    {''.join(mesh_paths())}
  </g>
{wordmark}
</svg>
"""


def blend(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    return tuple(round(a[i] * (1 - t) + b[i] * t) for i in range(3))


def hex_rgb(value: str) -> tuple[int, int, int]:
    return tuple(int(value[index:index + 2], 16) for index in (1, 3, 5))


def png_chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


def set_pixel(pixels: list[list[tuple[int, int, int]]], x: int, y: int, color: tuple[int, int, int]) -> None:
    size = len(pixels)
    if 0 <= x < size and 0 <= y < size:
        pixels[y][x] = color


def line(
    pixels: list[list[tuple[int, int, int]]],
    start: tuple[float, float],
    end: tuple[float, float],
    color: tuple[int, int, int],
    width: int = 2,
) -> None:
    x0, y0 = start
    x1, y1 = end
    steps = max(1, int(math.hypot(x1 - x0, y1 - y0) * 1.5))
    for step in range(steps + 1):
        t = step / steps
        x = round(x0 + (x1 - x0) * t)
        y = round(y0 + (y1 - y0) * t)
        for dx in range(-width, width + 1):
            for dy in range(-width, width + 1):
                if dx * dx + dy * dy <= width * width:
                    set_pixel(pixels, x + dx, y + dy, color)


def fill_polygon(
    pixels: list[list[tuple[int, int, int]]],
    points: list[tuple[float, float]],
    color: tuple[int, int, int],
) -> None:
    min_y = max(0, math.floor(min(y for _, y in points)))
    max_y = min(len(pixels) - 1, math.ceil(max(y for _, y in points)))
    for y in range(min_y, max_y + 1):
        intersections: list[float] = []
        for index, start in enumerate(points):
            end = points[(index + 1) % len(points)]
            x0, y0 = start
            x1, y1 = end
            if y0 == y1 or y < min(y0, y1) or y >= max(y0, y1):
                continue
            intersections.append(x0 + (y - y0) * (x1 - x0) / (y1 - y0))
        intersections.sort()
        for index in range(0, len(intersections) - 1, 2):
            start = max(0, math.ceil(intersections[index]))
            end = min(len(pixels), math.floor(intersections[index + 1]) + 1)
            for x in range(start, end):
                pixels[y][x] = color


def app_png(size: int) -> bytes:
    supersample = 2
    canvas = size * supersample
    dark0 = hex_rgb(PALETTES["dark"]["background"][0])
    dark1 = hex_rgb(PALETTES["dark"]["background"][1])
    aqua = hex_rgb(PALETTES["dark"]["end"])
    pixels = [
        [blend(dark0, dark1, (x + y) / (2 * canvas)) for x in range(canvas)]
        for y in range(canvas)
    ]
    scale = canvas / 256
    rim = [point(1, step / 36 * math.pi) for step in range(37)]
    lower = [(x * 0.94 + 128 * 0.06, y + 17 + 9 * (y - 102) / 81) for x, y in rim]
    fill_polygon(
        pixels,
        [(x * scale, y * scale) for x, y in rim + list(reversed(lower))],
        (15, 79, 91),
    )
    ring_count = 14
    segment_count = 48
    for ring in range(ring_count):
        inner = ring / ring_count
        outer = (ring + 1) / ring_count
        for segment in range(segment_count):
            start = segment / segment_count * math.tau
            end = (segment + 1) / segment_count * math.tau
            corners = [
                point(inner, start),
                point(outer, start),
                point(outer, end),
                point(inner, end),
            ]
            fill_polygon(
                pixels,
                [(x * scale, y * scale) for x, y in corners],
                surface_color((inner + outer) / 2, (start + end) / 2, "dark"),
            )
    for ring in range(2, 14):
        radius = ring / 13
        points = [point(radius, step / 95 * math.tau) for step in range(96)]
        for a, b in zip(points, points[1:]):
            line(
                pixels,
                (a[0] * scale, a[1] * scale),
                (b[0] * scale, b[1] * scale),
                blend((85, 194, 168), aqua, radius),
                supersample - 1,
            )
    for meridian in range(24):
        angle = meridian / 24 * math.tau
        points = [point(step / 13, angle) for step in range(14)]
        for a, b in zip(points, points[1:]):
            line(
                pixels,
                (a[0] * scale, a[1] * scale),
                (b[0] * scale, b[1] * scale),
                blend((36, 115, 112), aqua, meridian / 23 * 0.35),
                supersample - 1,
            )
    for a, b in zip(rim, rim[1:]):
        line(
            pixels,
            (a[0] * scale, a[1] * scale),
            (b[0] * scale, b[1] * scale),
            aqua,
            supersample + 1,
        )

    rows = bytearray()
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            sample = [
                pixels[y0][x0]
                for y0 in range(y * supersample, (y + 1) * supersample)
                for x0 in range(x * supersample, (x + 1) * supersample)
            ]
            row.extend(tuple(sum(channel) // len(sample) for channel in zip(*sample)))
        rows.extend(row)
    header = b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
    return header + png_chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + png_chunk(b"IEND", b"")


def ico_from_png(png: bytes) -> bytes:
    header = struct.pack("<HHH", 0, 1, 1)
    entry = struct.pack("<BBBBHHII", 32, 32, 0, 0, 1, 32, len(png), 22)
    return header + entry + png


def main() -> None:
    PUBLIC.mkdir(parents=True, exist_ok=True)
    for theme in PALETTES:
        (PUBLIC / f"kernova-mark-{theme}.svg").write_text(svg(True, theme), encoding="utf-8")
        (PUBLIC / f"kernova-lockup-{theme}.svg").write_text(svg(False, theme), encoding="utf-8")
    (PUBLIC / "favicon.svg").write_text(svg(True, "dark"), encoding="utf-8")
    # Preserve the previous public URLs as generated Kernova artwork for clients
    # that cached those asset paths.
    (PUBLIC / "paperos.svg").write_text(svg(True, "dark"), encoding="utf-8")
    app_icon = app_png(512)
    (PUBLIC / "kernova-app-icon.png").write_bytes(app_icon)
    (PUBLIC / "apple-touch-icon.png").write_bytes(app_png(180))
    (PUBLIC / "favicon-16.png").write_bytes(app_png(16))
    (PUBLIC / "favicon-32.png").write_bytes(app_png(32))
    (PUBLIC / "favicon.ico").write_bytes(ico_from_png((PUBLIC / "favicon-32.png").read_bytes()))
    legacy_assets = ROOT / "frontend" / "Assets"
    legacy_assets.mkdir(parents=True, exist_ok=True)
    (legacy_assets / "paperos-mark.svg").write_text(svg(True, "dark"), encoding="utf-8")
    (legacy_assets / "paperos-lockup.svg").write_text(svg(False, "dark"), encoding="utf-8")


if __name__ == "__main__":
    main()
