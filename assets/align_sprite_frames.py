"""
The 4 walk frames (and 2 idle frames) were cropped to their own tight
content bounds, so they're each a slightly different size — if used as-is
in a sprite sheet, the character would visibly jitter/shift between
frames instead of walking in place. This re-crops every frame to its
*true* tight bounding box, then pastes each onto a shared canvas sized to
the largest frame, center-aligned horizontally and bottom-aligned (feet
on a common baseline) vertically — the standard way hand-authored sprite
sheets keep a character grounded across frames.
"""
from PIL import Image
import numpy as np
import os

SPRITES = "/home/claude/project/free_person_to_person_file_sharing-main/assets/sprites"


def tight_bbox(im: Image.Image):
    arr = np.array(im)
    alpha = arr[..., 3]
    ys, xs = np.where(alpha > 10)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def build_sheet(names, out_name, extra_bottom_pad=6):
    imgs = [Image.open(os.path.join(SPRITES, f"{n}.png")) for n in names]
    boxes = [tight_bbox(im) for im in imgs]
    crops = [im.crop(b) for im, b in zip(imgs, boxes)]

    cw = max(c.width for c in crops)
    ch = max(c.height for c in crops) + extra_bottom_pad

    frames = []
    for c in crops:
        canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        x = (cw - c.width) // 2
        y = ch - extra_bottom_pad - c.height  # bottom-align (feet baseline)
        canvas.paste(c, (x, y), c)
        frames.append(canvas)

    sheet = Image.new("RGBA", (cw * len(frames), ch), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        sheet.paste(f, (i * cw, 0), f)
    sheet.save(os.path.join(SPRITES, out_name))
    print(out_name, "frame size:", cw, "x", ch, "frames:", len(frames))
    return cw, ch


walk_cw, walk_ch = build_sheet(["walk_1", "walk_2", "walk_3", "walk_4"], "girl_walk.png")
idle_cw, idle_ch = build_sheet(["idle_1", "idle_2"], "girl_idle.png")
print("aspect walk:", walk_cw / walk_ch, "aspect idle:", idle_cw / idle_ch)
