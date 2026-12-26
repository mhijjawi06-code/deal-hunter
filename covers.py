# Downloads Steam covers and packs them into covers-N.jpg sheets (8 x 5) plus covers.json {id: position}.
import json,io,os,sys,urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image,ImageFilter
D=os.path.dirname(os.path.abspath(__file__));C=sys.argv[1];TOTAL=240;W,H=240,360
main=[g['id'] for g in json.load(open(D+'/prices.json'))['games']]
ids=list(dict.fromkeys(main+[l.split(',')[0] for l in open(D+'/games.csv',encoding='utf8')]))[:TOTAL+40]
def one(i):
    p=f'{C}/{i}.jpg'
    if not os.path.exists(p):
        try:
            u=f'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{i}/library_600x900.jpg'
            b=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'PriceCheckClient/1.0'}),timeout=15).read()
            Image.open(io.BytesIO(b)).convert('RGB').resize((W,H),Image.LANCZOS).save(p,quality=92)
        except Exception as e: return i,str(e)[:60]
    return i,None
with ThreadPoolExecutor(6) as ex: res=list(ex.map(one,ids))
# newer games keep covers at other addresses: use the small wide picture on a blurred copy of itself
miss=[i for i,e in res if e]
def get(u): return urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'PriceCheckClient/1.0'}),timeout=20).read()
if miss:
    for d in json.loads(get('https://www.cheapshark.com/api/1.0/deals?storeID=1&pageSize=60&steamAppID='+','.join(miss[:40]))):
        try:
            im=Image.open(io.BytesIO(get(d['thumb']))).convert('RGB');w=im.height*W//H
            bg=im.crop(((im.width-w)//2,0,(im.width+w)//2,im.height)).resize((W,H)).filter(ImageFilter.GaussianBlur(14)).point(lambda v:v*6//10)
            t=im.resize((W,im.height*W//im.width),Image.LANCZOS);bg.paste(t,(0,(H-t.height)//2));bg.save(f"{C}/{d['steamAppID']}.jpg",quality=92)
        except Exception as e: print('thumb',d['title'],str(e)[:70])
good=[i for i in ids if os.path.exists(f'{C}/{i}.jpg')][:TOTAL]
print('covers',len(good),'missing in main list',[i for i in main if i not in good],{e for _,e in res if e})
pos={}
for s in range(0,len(good),40):
    im=Image.new('RGB',(W*8,H*5))
    for k,i in enumerate(good[s:s+40]): im.paste(Image.open(f'{C}/{i}.jpg'),(k%8*W,k//8*H));pos[i]=s+k
    im.save(f'{D}/unreviewed-{s//40}.jpg',quality=80,optimize=True)
json.dump(pos,open(D+'/unreviewed.json','w'))
