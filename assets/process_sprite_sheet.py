"""
Slices the ChatGPT-generated reference sheet (uploaded by the user) into
individual sprite PNGs with a clean transparent background, replacing the
hand-coded placeholder art. Background removal uses a neutrality+brightness
test (not a flat threshold) so warm/cool-tinted light content — the cream
cloud fill, pale skin tones, etc — survives while the actual white canvas
goes transparent, including a short feather band so edges don't look cut
out with a hard ring.
"""
from PIL import Image
import numpy as np
import os

SRC = "/mnt/user-data/uploads/file_00000000f264821196a8f03e2cf3f46a.png"
OUT = "/home/claude/project/free_person_to_person_file_sharing-main/assets/sprites"
os.makedirs(OUT, exist_ok=True)

img = Image.open(SRC).convert("RGB")
arr = np.array(img).astype(np.int16)

boxes = {
    "walk_1": (82, 23, 291, 389),
    "walk_2": (385, 24, 589, 389),
    "walk_3": (672, 24, 876, 389),
    "walk_4": (942, 25, 1150, 389),
    "idle_1": (93, 416, 282, 755),
    "idle_2": (395, 417, 581, 755),
    "prop_tree_raw": (569, 740, 793, 1027),
    "tile_path_raw": (43, 785, 287, 1019),
    "tile_grass_raw": (309, 785, 549, 1019),
    "prop_bush_raw": (800, 830, 984, 1028),
    "prop_cloud_raw": (1001, 826, 1215, 991),
    "icon_send_raw": (362, 1039, 566, 1233),
    "icon_receive_raw": (628, 1041, 824, 1228),
}


def remove_background(rgb: np.ndarray) -> np.ndarray:
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = np.max(rgb, axis=-1)
    mn = np.min(rgb, axis=-1)
    neutrality = mx - mn
    brightness = mn

    alpha = np.full(rgb.shape[:2], 255, dtype=np.float32)
    bg = (neutrality <= 6) & (brightness >= 246)
    edge = (~bg) & (neutrality <= 10) & (brightness >= 236)

    alpha[bg] = 0
    # feather: interpolate 0..255 across the edge band by brightness
    if edge.any():
        t = np.clip((brightness[edge].astype(np.float32) - 236) / (246 - 236), 0, 1)
        alpha[edge] = (1 - t) * 255

    out = np.dstack([rgb, alpha.astype(np.uint8)])
    return out


PAD = 6
results = {}
for name, (x0, y0, x1, y1) in boxes.items():
    x0p, y0p = max(0, x0 - PAD), max(0, y0 - PAD)
    x1p, y1p = min(arr.shape[1], x1 + PAD), min(arr.shape[0], y1 + PAD)
    crop = arr[y0p:y1p, x0p:x1p].astype(np.uint8)
    rgba = remove_background(crop)
    out_img = Image.fromarray(rgba, "RGBA")
    path = os.path.join(OUT, f"{name}.png")
    out_img.save(path)
    results[name] = out_img.size
    print(name, out_img.size)
