# Builds a cover from the game's own official wide artwork: a part with no woman in it, plus the official logo.
# CROPS: game id -> (centre x, top, height) measured on the artwork at 620 x 200. Width is two thirds of the height.
import os
from PIL import Image, ImageFilter, ImageStat

CROPS = {
    '3240220': (395, 0, 200), '1086940': (345, 0, 200), '1172380': (315, 76, 124), '883710': (250, 0, 200),
    '2054970': (310, 0, 200), '1716740': (225, 0, 200), '1462040': (385, 40, 133), '368500': (325, 60, 140),
    '594650': (415, 0, 200), '582010': (375, 0, 200), '2246340': (440, 0, 200), '1771300': (415, 0, 200),
    '306130': (460, 60, 127), '1361210': (290, 0, 200), '236850': (367, 0, 200), '1172710': (303, 0, 200),
    '440900': (375, 0, 200), '435150': (428, 68, 132), '1468810': (395, 0, 200), '2344520': (545, 0, 200),
    '1091500': (425, 74, 116), '1888930': (480, 0, 200), '2531310': (190, 0, 200), '1151640': (120, 0, 200),
    '2420110': (420, 0, 200), '1623730': (545, 0, 200), '504230': (118, 0, 200), '2001120': (500, 0, 200),
    '1426210': (480, 0, 200), '1903340': (270, 0, 200), '2124490': (313, 0, 200), '524220': (262, 55, 145),
    '3159330': (295, 8, 90), '346110': (300, 0, 200), '322330': (325, 0, 200), '221100': (350, 0, 200),
    '648800': (480, 0, 200), '2399830': (430, 50, 150), '1794680': (185, 0, 200), '1142710': (360, 0, 200),
    '477160': (330, 0, 200), '457140': (303, 0, 150), '552520': (235, 0, 200), '433340': (130, 0, 200),
    '1304930': (415, 0, 200), '728880': (440, 60, 140), '391220': (205, 0, 200), '582660': (270, 0, 200),
    '1466860': (325, 57, 90), '1808500': (345, 0, 200), '1145350': (90, 0, 200), '1604030': (300, 0, 200),
    '774171': (510, 0, 200), '1687950': (130, 0, 200), '242760': (500, 0, 200), '1326470': (420, 0, 200),
    '2527500': (100, 0, 110), '381210': (130, 0, 200),
}
W, H = 240, 360


def logo(i, folder):
    lg = Image.open(f'{folder}/{i}.png').convert('RGBA')
    if i == '1808500':  # its logo file is a banner with people: keep only the cream lettering
        lg = lg.crop((0, 0, int(lg.width * .62), lg.height))
        r, g, b, _ = lg.split()
        a = Image.new('L', lg.size)
        a.putdata([255 if min(p) > 165 else 0 for p in zip(r.getdata(), g.getdata(), b.getdata())])
        _, y0, _, y1 = a.crop((0, 0, int(a.width * .75), a.height)).getbbox()  # drop specks around the words
        lg.putalpha(a.filter(ImageFilter.GaussianBlur(.6)))
        lg = lg.crop((0, y0, int(lg.width * .915), y1))
    return lg.crop(lg.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox())


def art_cover(i, heroes, logos):
    cx, top, h = CROPS[i]
    im = Image.open(f'{heroes}/{i}.jpg').convert('RGB')
    k = im.width / 620
    w = h * 2 / 3
    x = min(max(cx - w / 2, 0), 620 - w)
    im = im.crop((round(x * k), round(top * k), round((x + w) * k), round((top + h) * k))).resize((W, H), Image.LANCZOS)
    lg = logo(i, logos)
    s = min(W * .86 / lg.width, H * .3 / lg.height)
    lg = lg.resize((max(1, round(lg.width * s)), max(1, round(lg.height * s))), Image.LANCZOS)
    solid = lg.getchannel('A').point(lambda v: 255 if v > 90 else 0)
    dark_logo = ImageStat.Stat(lg.convert('L'), solid).mean[0] < 95
    y = H - 24 - lg.height
    start = max(0, y - 70)
    fade = Image.new('L', (1, H))
    fade.putdata([0 if r < start else min(215, int((r - start) / 80 * 215)) for r in range(H)])
    im.paste(Image.new('RGB', (W, H), (244, 240, 232) if dark_logo else (8, 6, 10)), (0, 0), fade.resize((W, H)))
    im.paste(lg, ((W - lg.width) // 2, y), lg)
    return im


if __name__ == '__main__':
    import sys
    ids = sys.argv[4].split(',') if len(sys.argv) > 4 else list(CROPS)
    out = Image.new('RGB', (W * 8, H * -(-len(ids) // 8)))
    for n, i in enumerate(ids):
        out.paste(art_cover(i, sys.argv[1], sys.argv[2]), (n % 8 * W, n // 8 * H))
    out.save(sys.argv[3], quality=90)
