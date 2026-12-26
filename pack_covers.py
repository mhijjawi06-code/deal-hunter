# Packs reviewed covers into sheets. A cover that shows a woman's hair or body is replaced by the
# game's official logo on a soft wash of that cover's own colours, so no figure remains.
# Only covers a person has looked at belong here; every other game shows a plain title cover.
import json, os, sys
from PIL import Image, ImageFilter, ImageStat
from art_covers import logo

D = os.path.dirname(os.path.abspath(__file__))
C, L = sys.argv[1], sys.argv[2]  # folders of covers (<steam id>.jpg) and logos (<steam id>.png)
W, H = 240, 360
LOGO = '''
1091500 1086940 582010 3240220 1888930 2531310 1151640 2420110 2246340 1623730
504230 1426210 2001120 1903340 1172380 2054970 2124490 883710 524220 1687950 1462040 1716740 3159330
368500 381210 346110 322330
242760 221100 1326470 648800 594650 2399830 1794680 1771300 1142710
435150 1468810 477160 457140 552520 433340 306130 1304930 1361210 728880 1808500 391220 582660 236850 1466860 1145350 1172710
1604030 2527500 2344520 774171 440900
'''.split()
# looked at again: helmet, mask, distant shadow, or men only
BACK = '526870 1030300 1985820 1517290 632360 2050650 1203620 1446780 4348910'.split()


def wash(i):
    im = Image.open(f'{C}/{i}.jpg').convert('RGB')
    bg = im.resize((3, 4), Image.BOX).resize((W, H), Image.BICUBIC).filter(ImageFilter.GaussianBlur(30))
    lg = logo(i, L)
    s = min(W * .84 / lg.width, H * .5 / lg.height)
    lg = lg.resize((max(1, round(lg.width * s)), max(1, round(lg.height * s))), Image.LANCZOS)
    light = ImageStat.Stat(lg.convert('L'), lg.getchannel('A').point(lambda v: 255 if v > 90 else 0)).mean[0]
    bg = bg.point(lambda v: int(v * .68)) if light > 95 else bg.point(lambda v: int(130 + v * .49))
    bg.paste(lg, ((W - lg.width) // 2, (H - lg.height) // 2), lg)
    return bg


old = [i for i, _ in sorted(json.load(open(D + '/covers.json')).items(), key=lambda x: x[1])]
main = [g['id'] for g in json.load(open(D + '/prices.json'))['games']]
have = set(old) | set(BACK) | set(LOGO)
order = [i for i in main if i in have] + [i for i in old + BACK + LOGO if i not in main]
order = [i for i in dict.fromkeys(order) if i != "2807960"]  # blank picture
pos = {}
for s in range(0, len(order), 40):
    part = order[s:s + 40]
    im = Image.new('RGB', (W * 8, H * 5))
    for k, i in enumerate(part):
        im.paste(wash(i) if i in LOGO else Image.open(f'{C}/{i}.jpg'), (k % 8 * W, k // 8 * H))
        pos[i] = s + k
    im.save(f'{D}/covers-{s // 40}.jpg', quality=80, optimize=True)
json.dump(pos, open(D + '/covers.json', 'w'))
print('covers', len(order), 'logo covers', len(LOGO), 'main list', sum(i in pos for i in main), 'of', len(main))
if len(sys.argv) > 3:  # one picture of every logo cover, to look over
    prev = Image.new('RGB', (W * 10, H * -(-len(LOGO) // 10)))
    for k, i in enumerate(LOGO):
        prev.paste(wash(i), (k % 10 * W, k // 10 * H))
    prev.resize((prev.width * 3 // 4, prev.height * 3 // 4)).save(sys.argv[3], quality=88)
