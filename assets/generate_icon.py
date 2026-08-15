"""Generates the app icon: a pixel crystal on a warm circular badge."""
from PIL import Image, ImageDraw
import os

ROOT = os.path.dirname(__file__)
PUB = os.path.join(os.path.dirname(ROOT), "public")

N = 24  # native grid
grid = [["." for _ in range(N)] for _ in range(N)]


def put(x, y, c):
    if 0 <= x < N and 0 <= y < N:
        grid[y][x] = c


PAL = {
    "b": "#FBF3DE",  # badge bg
    "x": "#8B6F47",  # badge border
    "a": "#F3966B",  # crystal fill
    "A": "#D97250",  # crystal shade
    "w": "#FFD9C2",  # crystal highlight
    "o": "#4A3F2E",  # outline
}

# circular badge
cx, cy, r = 11.5, 11.5, 11
for y in range(N):
    for x in range(N):
        dx, dy = x - cx, y - cy
        d = (dx * dx + dy * dy) ** 0.5
        if d <= r:
            put(x, y, "b")
        if r - 1.4 <= d <= r:
            put(x, y, "x")

# crystal (diamond) shape, centered
diamond = [
    "....a....",
    "...aAa...",
    "..aaaAa..",
    ".aaaaaAa.",
    "aaaaaaaAa",
    ".wAAAAAa.",
    "..wAAAa..",
    "...wAa...",
    "....w....",
]
ox, oy = 7, 7
for y, row in enumerate(diamond):
    for x, ch in enumerate(row):
        if ch != ".":
            put(ox + x, oy + y, ch)

# outline pass around crystal only (not badge edge)
filled = lambda x, y: 0 <= x < N and 0 <= y < N and grid[y][x] in ("a", "A", "w")
for y in range(N):
    for x in range(N):
        if grid[y][x] == "b":
            if any(filled(x + dx, y + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                grid[y][x] = "o"

img = Image.new("RGBA", (N, N), (0, 0, 0, 0))
px = img.load()
for y in range(N):
    for x in range(N):
        c = grid[y][x]
        if c != ".":
            hexcol = PAL[c]
            r_, g_, b_ = int(hexcol[1:3], 16), int(hexcol[3:5], 16), int(hexcol[5:7], 16)
            px[x, y] = (r_, g_, b_, 255)

for size, name in [(192, "icon-192.png"), (512, "icon-512.png")]:
    out = img.resize((size, size), Image.NEAREST)
    out.save(os.path.join(PUB, name))
    print(name, out.size)
