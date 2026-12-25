"""生成应用图标：红方框 + 米白纸 + 楷体「格」"""
from PIL import Image, ImageDraw, ImageFont
import os

S = 512
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# 圆角红底
r = 96
d.rounded_rectangle([8, 8, S - 8, S - 8], radius=r, fill=(179, 74, 60, 255))

# 内部米白纸
pad = 64
d.rounded_rectangle([pad, pad, S - pad, S - pad], radius=32, fill=(250, 247, 240, 255))

# 纸上画 3x3 红格
cell = (S - 2 * pad - 32) // 3
x0, y0 = pad + 16, pad + 16
for i in range(4):
    d.line([x0 + i * cell, y0, x0 + i * cell, y0 + 3 * cell], fill=(216, 87, 74, 255), width=6)
    d.line([x0, y0 + i * cell, x0 + 3 * cell, y0 + i * cell], fill=(216, 87, 74, 255), width=6)

# 中央「格」字
font = None
for path in [
    r"C:\Windows\Fonts\simkai.ttf",
    r"C:\Windows\Fonts\msyh.ttc",
    r"C:\Windows\Fonts\simhei.ttf",
]:
    if os.path.exists(path):
        font = ImageFont.truetype(path, int(S * 0.42))
        break

if font:
    text = "格"
    bbox = d.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    d.text(
        ((S - tw) / 2 - bbox[0], (S - th) / 2 - bbox[1] - 6),
        text,
        font=font,
        fill=(43, 39, 33, 255),
    )

out = os.path.join(os.path.dirname(__file__), "build")
os.makedirs(out, exist_ok=True)
img.save(os.path.join(out, "icon.png"))
img.save(
    os.path.join(out, "icon.ico"),
    sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)],
)
print("ok", os.path.join(out, "icon.ico"))
