"""
DIDDY TRANSFER — pixel art asset generator.

Every sprite here is authored as a literal grid of pixels (a 2D array of
palette indices), the same way 8/16-bit era sprites were made by hand —
no AI image generation involved. Native resolution is kept tiny (16-32px)
and the browser scales it up with `image-rendering: pixelated` so edges
stay crisp at any display size.

Run:  python3 generate_sprites.py
Output: ./sprites/*.png  (native res, transparent background)
"""
from PIL import Image
import os

OUT = os.path.join(os.path.dirname(__file__), "sprites")
os.makedirs(OUT, exist_ok=True)

# ---------------------------------------------------------------- palette --
P = {
    ".": None,  # transparent
    "o": "#3A3226",  # soft outline (warm near-black, not pure black)
    "s": "#F4C9A0",  # skin
    "S": "#E0A876",  # skin shadow
    "h": "#6B4226",  # hair
    "j": "#8B5A34",  # hair highlight (single-char key: rows get joined to strings, multi-char keys corrupt alignment)
    "H": "#4E2F1B",  # hair shadow
    "d": "#7FB88A",  # dress
    "D": "#5C9268",  # dress shadow
    "b": "#6B4226",  # shoes/boots
    "e": "#2E2A25",  # eyes
    "c": "#F3A6C1",  # cheek blush / pink accents
    "w": "#FBF3DE",  # white/cream highlight
    "G": "#6FA855",  # grass mid
    "g": "#9FCB7D",  # grass light
    "K": "#4F8A3E",  # grass dark / leaf shadow
    "p": "#D8C79A",  # dirt path light
    "P": "#BFA870",  # dirt path dark
    "t": "#7A5738",  # tree trunk
    "l": "#4F8A3E",  # leaf
    "L": "#6FA855",  # leaf light
    "y": "#F6D65D",  # flower yellow
    "k": "#F3A6C1",  # flower pink
    "u": "#8FD3E8",  # water / sky
    "U": "#5FB8CE",  # water dark
    "n": "#FFFFFF",  # cloud white
    "N": "#DCEFF2",  # cloud shade
    "a": "#F3966B",  # accent coral (send)
    "A": "#D97250",  # accent coral dark
    "m": "#8FB8D9",  # accent blue (receive)
    "M": "#6E97BE",  # accent blue dark
    "x": "#8B6F47",  # panel border dark (wood)
    "X": "#C9A86B",  # panel border light (wood)
    "f": "#FBF3DE",  # panel paper
}

assert all(len(k) == 1 for k in P), (
    "palette keys must be exactly 1 character — rows get joined into plain "
    "strings, so a multi-char key silently shifts every pixel after it"
)


def draw(rows, scale=1):
    h = len(rows)
    w = len(rows[0])
    assert all(len(r) == w for r in rows), "all rows must have equal length (mismatched row = corrupted sprite)"
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = img.load()
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            hexcol = P.get(ch)
            if hexcol:
                r = int(hexcol[1:3], 16)
                g = int(hexcol[3:5], 16)
                b = int(hexcol[5:7], 16)
                px[x, y] = (r, g, b, 255)
    if scale > 1:
        img = img.resize((w * scale, h * scale), Image.NEAREST)
    return img


# ============================================================= character ==
# 24x32 chibi girl (upgraded from 16x24 for finer shading/detail),
# front-facing walk cycle. Two-tone dress, hair highlight/shadow,
# proper 4-frame limb articulation.

def char_frame(leg="a", arm_bob=0, body_bob=0):
    """leg: 'a' (left fwd) | 'b' (right fwd) | 'i' (idle/together)"""
    W, H = 24, 32
    rows = [["." for _ in range(W)] for _ in range(H)]

    def put(x, y, ch):
        if 0 <= x < W and 0 <= y < H:
            rows[y][x] = ch

    yo = body_bob

    # --- hair, back mass ---
    for y in range(3 + yo, 14 + yo):
        for x in range(6, 18):
            put(x, y, "h")
    # hair shadow (underside / nape)
    for y in range(12 + yo, 14 + yo):
        for x in range(6, 18):
            put(x, y, "H")
    # hair highlight streak (top-left, gives it volume)
    for x in range(8, 12):
        put(x, 3 + yo, "j")
    # bangs
    for x in range(7, 17):
        put(x, 2 + yo, "h")
    for x in range(8, 16):
        put(x, 1 + yo, "h")

    # --- face ---
    for y in range(6 + yo, 13 + yo):
        for x in range(8, 16):
            put(x, y, "s")
    # jaw shadow
    for x in range(9, 15):
        put(x, 12 + yo, "S")
    # eyes + brows — small distinct dots, one clear row of gap from brow,
    # and a real 4px gap between the two eyes so they don't optically merge
    put(9, 9 + yo, "e"); put(10, 9 + yo, "e")
    put(14, 9 + yo, "e"); put(15, 9 + yo, "e")
    put(9, 7 + yo, "H"); put(14, 7 + yo, "H")
    # blush
    put(8, 10 + yo, "c"); put(15, 10 + yo, "c")
    # small nose shadow
    put(12, 11 + yo, "S")

    # side hair strands past the face, down to shoulders
    for y in range(8 + yo, 16 + yo):
        put(6, y, "h"); put(7, y, "H")
        put(16, y, "H"); put(17, y, "h")

    # --- neck + collar ---
    put(11, 13 + yo, "S"); put(12, 13 + yo, "S")

    # --- dress: two-tone trapezoid with center fold + hem trim ---
    for y in range(14 + yo, 24 + yo):
        spread = (y - (14 + yo)) // 2
        lo, hi = 8 - spread, 16 + spread
        for x in range(lo, hi):
            put(x, y, "d")
        # center fold shadow line
        put((lo + hi) // 2, y, "D")
    # hem trim (accent band near the bottom of the dress)
    for x in range(4, 20):
        put(x, 22 + yo, "D")
        put(x, 23 + yo, "D")

    # --- arms ---
    ay = 15 + yo
    put(5, ay + arm_bob, "s"); put(5, ay + 1 + arm_bob, "s")
    put(4, ay + 1 + arm_bob, "S")
    put(18, ay - arm_bob, "s"); put(18, ay + 1 - arm_bob, "s")
    put(19, ay + 1 - arm_bob, "S")

    # --- legs + shoes (walk cycle) ---
    ly = 24
    if leg == "i":
        for x in (9, 10):
            put(x, ly, "s"); put(x, ly + 1, "s"); put(x, ly + 2, "s")
        for x in (13, 14):
            put(x, ly, "s"); put(x, ly + 1, "s"); put(x, ly + 2, "s")
        for x in (9, 10):
            put(x, ly + 3, "b")
        for x in (13, 14):
            put(x, ly + 3, "b")
    elif leg == "a":  # left leg forward, right leg back+raised
        for x in (7, 8):
            put(x, ly, "s"); put(x, ly + 1, "s")
        put(7, ly + 2, "b"); put(8, ly + 2, "b")
        for x in (14, 15):
            put(x, ly, "s"); put(x, ly + 1, "s"); put(x, ly + 2, "s")
        put(14, ly + 3, "b"); put(15, ly + 3, "b")
    else:  # right leg forward
        for x in (14, 15):
            put(x, ly, "s"); put(x, ly + 1, "s")
        put(14, ly + 2, "b"); put(15, ly + 2, "b")
        for x in (7, 8):
            put(x, ly, "s"); put(x, ly + 1, "s"); put(x, ly + 2, "s")
        put(7, ly + 3, "b"); put(8, ly + 3, "b")

    # outline pass
    filled = lambda x, y: 0 <= x < W and 0 <= y < H and rows[y][x] != "."
    outline_cells = []
    for y in range(H):
        for x in range(W):
            if not filled(x, y):
                if any(filled(x + dx, y + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                    outline_cells.append((x, y))
    for x, y in outline_cells:
        rows[y][x] = "o"

    return ["".join(r) for r in rows]


char_walk_1 = char_frame(leg="a", arm_bob=1)
char_walk_2 = char_frame(leg="i", arm_bob=0)
char_walk_3 = char_frame(leg="b", arm_bob=-1)
char_walk_4 = char_frame(leg="i", arm_bob=0)
char_idle_1 = char_frame(leg="i", body_bob=0)
char_idle_2 = char_frame(leg="i", body_bob=1)

SCALE = 10
# Build a horizontal walk spritesheet (4 frames) + idle spritesheet (2 frames)
walk_frames = [char_walk_1, char_walk_2, char_walk_3, char_walk_4]
idle_frames = [char_idle_1, char_idle_2]


def spritesheet(frames, scale):
    fw, fh = len(frames[0][0]), len(frames[0])
    sheet = Image.new("RGBA", (fw * len(frames) * scale, fh * scale), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        frame_img = draw(f, scale=scale)
        sheet.paste(frame_img, (i * fw * scale, 0), frame_img)
    return sheet, fw * scale, fh * scale


walk_sheet, fw, fh = spritesheet(walk_frames, SCALE)
walk_sheet.save(os.path.join(OUT, "girl_walk.png"))
idle_sheet, _, _ = spritesheet(idle_frames, SCALE)
idle_sheet.save(os.path.join(OUT, "girl_idle.png"))
print(f"girl_walk.png frame={fw}x{fh} frames=4")
print(f"girl_idle.png frame={fw}x{fh} frames=2")

# ==================================================================== tiles ==
# 16x16 tiles, scaled.

def tile(rows, name, scale=10):
    img = draw(rows, scale=scale)
    img.save(os.path.join(OUT, name))


grass = [
    "gggggGgggGggggGg",
    "gGggggggGgggggGg",
    "ggggGggggggGgggg",
    "GggggggGggggggGg",
    "gggGggggggGggggg",
    "ggggggGggggggGgg",
    "GgggGggggGgggggg",
    "gggggggggggggggg",
    "gggggggggggggggg",
    "GggggGgggggGggggg"[:16],
    "gggggggggggggggg",
    "gggGggggggggGgggg"[:16],
    "gggggggggggggggg",
    "ggggggggggggggGg",
    "gggggggggggggggg",
    "GGGGGGGGGGGGGGGG",
]
tile(grass, "tile_grass.png")

grass_flowers = [
    "gggggGgggGggggGg",
    "gGggggggGgggggGg",
    "ggygGggggggKgggg",
    "GggggggGggggggGg",
    "gggGgggygGgggggg",
    "ggggggGggggggGgg",
    "GgggKggggGgggggg",
    "gggggggggggggggg",
    "gggygggggggkgggg",
    "GggggGgggggGggggg"[:16],
    "gggggggggggggggg",
    "gggGgggkggggGgggg"[:16],
    "gggggggggggggggg",
    "ggggggggggggggGg",
    "gggggggggggggggg",
    "GGGGGGGGGGGGGGGG",
]
tile(grass_flowers, "tile_grass_flowers.png")

path = [
    "PpppppppppppppPp",
    "pppppppppppppppP",
    "ppPppppppppPppppp"[:16],
    "ppppppPppppppPppp"[:16],
    "pppppppppPppppppp"[:16],
    "pPpppppppppppPppp"[:16],
    "ppppppppPpppppppp"[:16],
    "pppPppppppppppppp"[:16],
    "ppppppppppPpppppp"[:16],
    "pPpppppppppppPppp"[:16],
    "ppppppPppppppPppp"[:16],
    "pppppppppPppppppp"[:16],
    "pPpppppppppppPppp"[:16],
    "ppppppppPppppppppp"[:16],
    "ppppppppppppppPppp"[:16],
    "PpppppppppppppppP"[:16],
]
tile(path, "tile_path.png")

water = [
    "uuuuuuuuuuuuuuuu",
    "uUuuuuuuuuuuUuuu",
    "uuuuUuuuuuuuuuuu",
    "uuuuuuuuUuuuuuuu",
    "uUuuuuuuuuuuuUuu",
    "uuuuuuUuuuuuuuuu",
    "uuuUuuuuuuUuuuuu",
    "uuuuuuuuuuuuuuuu",
    "uuuuuuuuuuuuuuuu",
    "uUuuuuUuuuuuuuuu",
    "uuuuuuuuuuUuuuuu",
    "uuuuUuuuuuuuuuUu",
    "uuuuuuuuuuuuuuuu",
    "uuUuuuuuuuUuuuuu",
    "uuuuuuuuuuuuuuuu",
    "uuuuuuuuuuuuuuuu",
]
tile(water, "tile_water.png")


# ================================================================= props ==
def sprite(rows, name, scale=10):
    img = draw(rows, scale=scale)
    img.save(os.path.join(OUT, name))
    return img


# small tree, 20x24
tree = [
    "....................",
    "........llll.......",
    "......llLLllll.....",
    ".....lLLllLLLl.....",
    "....llLLllllLll....",
    "...lllLLLlllLLll...",
    "....llLllLLlllll...",
    ".....lLLllLLLl.....",
    "......llllllll.....",
    "........tt..........",
    "........tt..........",
    "........tt..........",
    "........Tt..........",
] 
tree = [r.replace("T", "t").ljust(20, ".")[:20] for r in tree]
sprite(tree, "prop_tree.png")

# bush, 16x10
bush = [
    "................",
    "......LL........",
    "....LlllLl......",
    "...lLLllLLl.....",
    "..lLllLLllLl....",
    "..lLLllllLLl....",
    "...llLLLLll.....",
    "................",
]
sprite(bush, "prop_bush.png")

# signpost base (blank sign, text drawn in CSS/HTML on top), 20x24
sign = [
    "....................",
    "..XXXXXXXXXXXXXX....",
    ".XxxxxxxxxxxxxxxX...",
    ".XxffffffffffffxX...",
    ".XxffffffffffffxX...",
    ".XxffffffffffffxX...",
    ".XxffffffffffffxX...",
    ".XxffffffffffffxX...",
    ".XxxxxxxxxxxxxxxX...",
    "..XXXXXXXXXXXXXX....",
    "........tt..........",
    "........tt..........",
    "........tt..........",
    "........tt..........",
    "........tt..........",
    "......ttTTtt........",
]
sign = [r.replace("T", "t").ljust(20, ".")[:20] for r in sign]
sprite(sign, "prop_sign.png")

# cloud, 24x12 (two variants)
cloud1 = [
    "........nnnn............",
    "......nnnnnnnn..........",
    "....nnnnnnnnnnnn........",
    "..nnnnnnnnnnnnnnnn......",
    ".nnnnnnnnnnnnnnnnnnnn...",
    "NNNNNNNNNNNNNNNNNNNNNNNN",
][:6]
cloud1 = [r.ljust(24, ".")[:24] for r in cloud1]
sprite(cloud1, "prop_cloud1.png")

cloud2 = [
    "......nnnn..............",
    "....nnnnnnnnn...nnn.....",
    "..nnnnnnnnnnnnnnnnnnn...",
    ".nnnnnnnnnnnnnnnnnnnnnn.",
    "NNNNNNNNNNNNNNNNNNNNNNNN",
]
cloud2 = [r.ljust(25, ".")[:25] for r in cloud2]
sprite(cloud2, "prop_cloud2.png")

# ------------------------------------------------------------- icons (UI) --
# send icon: paper airplane, 16x16, coral accent
send_icon = [
    "................",
    "................",
    ".......A........",
    "......aAa.......",
    ".....aaaAa......",
    "....aaaaaAa.....",
    "...aaaaaaaAa....",
    "..aaaaaaaaaAa...",
    "...aaaaaaaAAa...",
    "....aaaAAaa.....",
    ".....aAaa.......",
    "......Aa........",
    "................",
    "................",
    "................",
    "................",
]
sprite(send_icon, "icon_send.png")

# receive icon: open envelope / basket, 16x16, blue accent
recv_icon = [
    "................",
    "................",
    "...MMMMMMMMMM...",
    "..MmmmmmmmmmmM..",
    ".MmmMmmmmmmMmmM.",
    ".Mmm.MmmmMm.mmM.",
    ".Mmm..MmMm..mmM.",
    ".Mmm...Mm...mmM.",
    ".MmmmmmmmmmmmmM.",
    ".MmmmmmmmmmmmmM.",
    ".MmmmmmmmmmmmmM.",
    "..MMMMMMMMMMMM..",
    "................",
    "................",
    "................",
    "................",
]
sprite(recv_icon, "icon_receive.png")

# sparkle / firefly particle, 6x6
spark = [
    "..w...",
    ".www..",
    "wwwww.",
    ".www..",
    "..w...",
    "......",
]
sprite(spark, "prop_spark.png", scale=6)

# speaker icon: box + cone silhouette, sound-wave dots (on) or a cross (off)
def speaker_icon(on: bool):
    N = 16
    rows = [["." for _ in range(N)] for _ in range(N)]

    def sput(x, y, c):
        if 0 <= x < N and 0 <= y < N:
            rows[y][x] = c

    for y in range(6, 10):
        for x in range(2, 5):
            sput(x, y, "o")
    for i, x in enumerate(range(5, 10)):
        top, bot = 7 - i, 8 + i
        for y in range(top, bot + 1):
            sput(x, y, "o")

    if on:
        for x, y in [(11, 5), (11, 6), (11, 9), (11, 10), (12, 4), (12, 11), (13, 3), (13, 12)]:
            sput(x, y, "a")
    else:
        for i in range(5):
            sput(10 + i, 4 + i, "A")
            sput(10 + i, 12 - i, "A")

    return ["".join(r) for r in rows]


sprite(speaker_icon(True), "icon_speaker_on.png", scale=8)
sprite(speaker_icon(False), "icon_speaker_off.png", scale=8)

print("All sprites generated.")
