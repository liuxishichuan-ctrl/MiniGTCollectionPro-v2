"""アプリアイコン（PNG）を作る。黒の面に銀の車のシルエットと赤の細い線（iPhone 版の配色）。
実行：python3 scripts/make_icons.py （Pillow が必要。作ったものは public/icons に入れてある）"""
from PIL import Image, ImageDraw, ImageFilter
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "icons")
os.makedirs(OUT, exist_ok=True)
S = 4  # 4倍で描いて縮める（線をなめらかにする）

def draw(size, safe=1.0, rounded=True):
    W = size * S
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    bg = Image.new("RGBA", (W, W))
    g = ImageDraw.Draw(bg)
    for y in range(W):  # 上から下へ少し明るさを変える
        t = y / W
        c = int(26 - 16 * t)
        g.line([(0, y), (W, y)], fill=(c, c, c + 2, 255))
    mask = Image.new("L", (W, W), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, W - 1, W - 1], radius=int(W * 0.22) if rounded else 0, fill=255)
    img.paste(bg, (0, 0), mask)

    d = ImageDraw.Draw(img)
    k = W * safe
    ox = (W - k) / 2
    oy = (W - k) / 2 + k * 0.04
    def P(x, y):
        return (ox + x * k, oy + y * k)
    silver = (189, 191, 199, 255)
    lw = max(2, int(k * 0.028))
    # 車の横から見た形（低いスポーツカー）
    body = [P(.14, .60), P(.14, .54), P(.20, .505), P(.34, .47), P(.43, .395), P(.60, .385), P(.70, .46), P(.84, .49), P(.88, .53), P(.88, .60)]
    d.line(body, fill=silver, width=lw, joint="curve")
    # 窓
    d.line([P(.40, .465), P(.46, .415), P(.59, .41), P(.655, .465), P(.40, .465)], fill=silver, width=max(1, lw // 2), joint="curve")
    # 車輪
    for cx in (.29, .73):
        r = k * 0.075
        x, y = P(cx, .60)
        d.ellipse([x - r, y - r, x + r, y + r], outline=silver, width=lw)
    # 下まわりの線
    d.line([P(.14, .60), P(.205, .60)], fill=silver, width=lw)
    d.line([P(.375, .60), P(.645, .60)], fill=silver, width=lw)
    d.line([P(.815, .60), P(.88, .60)], fill=silver, width=lw)
    # 赤の細い線
    d.line([P(.22, .74), P(.78, .74)], fill=(204, 43, 48, 255), width=max(2, int(k * 0.018)))
    return img.resize((size, size), Image.LANCZOS)

draw(192).save(os.path.join(OUT, "icon-192.png"))
draw(512).save(os.path.join(OUT, "icon-512.png"))
# マスク可能アイコン：形を切り取られても欠けないよう、四角いまま絵を中央 70% に収める
draw(512, safe=0.72, rounded=False).save(os.path.join(OUT, "icon-maskable-512.png"))
# iPhone のホーム画面用（角は iOS が丸めるので四角のまま）
draw(180, rounded=False).save(os.path.join(OUT, "apple-touch-icon.png"))
print("ok")
