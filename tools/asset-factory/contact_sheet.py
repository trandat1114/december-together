"""Compose review contact sheets from preview PNGs (system Python + Pillow).
python tools/asset-factory/contact_sheet.py out.png "Title" img1.png:label img2.png:label ...
"""
import sys
from PIL import Image, ImageDraw, ImageFont

out, title, *items = sys.argv[1:]
imgs = []
for it in items:
    path, _, label = it.rpartition(":") if ":" in it[2:] else (it, "", "")
    imgs.append((Image.open(path).convert("RGB"), label))
cols = min(len(imgs), 3)
rows = (len(imgs) + cols - 1) // cols
w, h = imgs[0][0].size
pad, head = 12, 44
sheet = Image.new("RGB", (cols * (w + pad) + pad, rows * (h + pad + 26) + pad + head), (24, 35, 54))
d = ImageDraw.Draw(sheet)
try:
    font = ImageFont.truetype("arial.ttf", 18)
    tfont = ImageFont.truetype("arialbd.ttf", 22)
except OSError:
    font = tfont = ImageFont.load_default()
d.text((pad, 12), title, fill=(244, 233, 214), font=tfont)
for i, (im, label) in enumerate(imgs):
    x = pad + (i % cols) * (w + pad)
    y = head + pad + (i // cols) * (h + pad + 26)
    sheet.paste(im, (x, y))
    d.text((x + 4, y + h + 4), label, fill=(244, 233, 214), font=font)
sheet.save(out)
print("sheet", out, sheet.size)
