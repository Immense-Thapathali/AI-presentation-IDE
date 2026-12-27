"""Run python logo/generate.py [reference.jpeg] with Pillow, NumPy and SciPy."""

import base64
import io
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy.interpolate import CubicSpline
from scipy.ndimage import binary_dilation, gaussian_filter, gaussian_filter1d


OUT = Path(__file__).resolve().parent
X0, Y0, SIDE = 141, 210, 910
HOOK_SCALE = 0.8
MARGIN = 0.02


def extract(source):
    with Image.open(source) as image:
        ref = image.convert("RGB").resize(
            (1320, round(image.height * 1320 / image.width)), Image.Resampling.LANCZOS
        )
    rgb = np.asarray(ref.crop((X0, Y0, X0 + SIDE, Y0 + SIDE)), dtype=float)
    chroma = rgb[..., 0] - rgb[..., 1]
    red = chroma > 70
    if not red.any():
        raise ValueError("Expected a red hook in the graph crop")

    # Keep the original luminance, including the faintest trails and crossings.
    # Only reconstruct the background underneath the old red hook.
    mask = binary_dilation(chroma > 24, iterations=2)
    gray = rgb[..., 1]
    support = gaussian_filter((~mask).astype(float), 4)
    background = gaussian_filter(np.where(mask, 0, gray), 4) / np.maximum(support, 1e-6)
    gray = np.where(mask, background, gray)
    tone = Image.fromarray(np.where(gray < 4, 0, gray).round().astype(np.uint8))

    # Fit both edges rather than drawing a constant-width stroke over the taper.
    ys, xs = np.nonzero(red)
    center = np.array([455 - X0, 648 - Y0])
    dx, dy = xs - center[0], ys - center[1]
    angle = np.arctan2(dy, dx)
    radius = np.hypot(dx, dy)
    bins = np.linspace(angle.min(), angle.max(), 18)
    edges = []
    for lo, hi in zip(bins[:-1], bins[1:]):
        r = radius[(angle >= lo) & (angle <= hi)]
        if r.size:
            edges.append(((lo + hi) / 2, r.min() - .5, r.max() + .5))
    theta, inner, outer = np.array(edges).T
    # JPEG chroma bleeds past the visible edge. Use the measured centerline
    # and taper the stroke to a fine, rounded tip.
    radius = gaussian_filter1d((outer + inner) / 2, 1.5, mode="nearest")
    angle = np.linspace(theta[0] + .09, theta[-1], 96)
    direction = np.column_stack((np.cos(angle), np.sin(angle)))
    line = center + .5 + direction * CubicSpline(theta, radius)(angle)[:, None]
    width = np.linspace(3.6, 1.25, len(line))[:, None]

    def cap(i, start):
        a = angle[i] + np.linspace(start, start + np.pi, 16)
        return line[i] + width[i] * np.column_stack((np.cos(a), np.sin(a)))

    outline = np.vstack((line + direction * width, cap(-1, 0),
                         (line - direction * width)[::-1], cap(0, np.pi)))
    pivot = (outline.min(axis=0) + outline.max(axis=0)) / 2
    return tone, pivot + HOOK_SCALE * (outline - pivot)


def svg(tone, hook):
    buf = io.BytesIO()
    tone.save(buf, "PNG", optimize=True)
    data = base64.b64encode(buf.getvalue()).decode("ascii")
    points = " ".join(f"{x:.2f},{y:.2f}" for x, y in hook)
    pad = SIDE * MARGIN / (1 - 2 * MARGIN)
    size = SIDE + 2 * pad
    return f"""<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="{-pad} {-pad} {size} {size}">
  <title>Aizawa attractor</title>
  <clipPath id="tile"><rect width="{SIDE}" height="{SIDE}" rx="{SIDE * .22}"/></clipPath>
  <image width="{SIDE}" height="{SIDE}" clip-path="url(#tile)" xlink:href="data:image/png;base64,{data}"/>
  <polygon points="{points}" fill="#ed2028"/>
</svg>
"""


def render(tone, hook, px, margin=MARGIN):
    size = max(1024, min(4096, px * 3))
    inset = round(size * margin)
    inner = size - 2 * inset
    art = tone.resize((inner, inner), Image.Resampling.LANCZOS).convert("RGB")
    draw = ImageDraw.Draw(art)
    points = [tuple(p) for p in hook * (inner / SIDE)]
    draw.polygon(points, fill="#ed2028")
    mask = Image.new("L", art.size)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, inner-1, inner-1), inner * .22, fill=255)
    base = Image.new("RGBA", (size, size))
    base.paste(art, (inset, inset), mask)
    return base.resize((px, px), Image.Resampling.LANCZOS)


if __name__ == "__main__":
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT.parent / "IMG_5190.jpeg"
    tone, hook = extract(source)
    (OUT / "aizawa.svg").write_text(svg(tone, hook), encoding="utf-8")
    for px in (1024, 4096):
        render(tone, hook, px).save(OUT / f"aizawa-{px}.png")
    sizes = (16, 24, 32, 48, 64, 128, 256)
    render(tone, hook, 256).save(
        OUT / "aizawa.ico", sizes=[(z, z) for z in sizes],
        append_images=[render(tone, hook, z) for z in sizes[:-1]],
    )
    render(tone, hook, 1024, 100/1024).save(OUT / "aizawa.icns")
