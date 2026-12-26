// Fetches Steam prices every hour and serves the app. Run: node server.js
const http=require('http'),fs=require('fs'),path=require('path');
const FILE=path.join(__dirname,'prices.json'),API='https://www.cheapshark.com/api/1.0';
const HOUR=36e5,UA='PriceCheckClient/1.0';
// Steam app ids to track. Add a game by adding its id.
const APPS=[1245620,1174180,1091500,292030,1593500,990080,413150,1145360,367520,1086940,1817070,814380,582010,105600,
 3405690,3240220,2358720,2322010,2651280,1888930,2531310,2215430,1151640,2420110,1551360,2246340,1364780,1778820,1850570,553850,
 1623730,1966720,739630,892970,252490,264710,275850,620,550,268910,504230,588650,646570,2379780,1426210,2001120,1030300,
 1903340,1172380,1774580,374320,1888160,2054970,2124490,883710,1196590,601150,524220,1687950,2161700,1462040,2909400,489830,
 377160,1716740,255710,294100,427520,526870,227300,1158310,289070,1295660,813780,244210,284160,2208920,3159330,812140,2807960,
 4435490,3606480,2933620,2519060,3595230,1985820,1985810,2000950,476600,311210,292730,209160,202970,42700,10090,7940,10180,42680,393080,2630,2620,
 1517290,1238810,1238840,1238860,1238820,3035570,582160,368500,289650,911400,311560,242050,3751950,33230,48190];
const NO_LOW=new Set(['292030']); // recorded low belongs to an earlier edition
const HIDE=/^game\s?billet$/i; // stores never offered as the cheapest
const get=async p=>{const r=await fetch(API+p,{headers:{'User-Agent':UA},signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error(`${r.status} ${p}`);return r.json()};
const wait=ms=>new Promise(r=>setTimeout(r,ms)),chunks=(a,n)=>a.length?[a.slice(0,n),...chunks(a.slice(n),n)]:[];
const read=()=>{try{return JSON.parse(fs.readFileSync(FILE,'utf8'))}catch{return{games:[]}}};
async function update(){
 const list=[];
 for(const c of chunks(APPS,40)){list.push(...await get(`/deals?storeID=1&pageSize=60&steamAppID=${c}`));await wait(1500)}
 if(!list.length)throw Error('empty price list');
 const stores=Object.fromEntries((await get('/stores')).map(s=>[s.storeID,s.storeName]));
 const info={};
 for(const c of chunks([...new Set(list.map(d=>d.gameID))],25)){await wait(1500);Object.assign(info,await get('/games?ids='+c))}
 const old=Object.fromEntries(read().games.map(g=>[g.id,g])),at=new Date().toISOString(),seen=new Set(),games=[];
 for(const d of list){
  const id=d.steamAppID,i=info[d.gameID],price=+d.salePrice,base=+d.normalPrice;
  if(seen.has(id)||!i||!(price>=0)||!(base>0))continue;seen.add(id);
  const offers=i.deals.filter(x=>!HIDE.test(stores[x.storeID]||'')),best=offers.length?offers.reduce((a,b)=>+b.price<+a.price?b:a):{price},hist=old[id]?.hist||[];
  if(hist.at(-1)?.p!==price)hist.push({t:at,p:price});
  games.push({id,name:d.title.replace(/\s+/g,' ').trim(),base,price,deal:d.dealID,at,
   // a low from before the release date may belong to another edition
   low:NO_LOW.has(id)||i.cheapestPriceEver.date<d.releaseDate?null:Math.min(+i.cheapestPriceEver.price,+best.price,price),
   best:+best.price<price?{store:stores[best.storeID]||'متجر آخر',price:+best.price,deal:best.dealID}:null,hist:hist.slice(-200)});
 }
 // a game missing from this reply keeps its last price and its older time
 for(const id in old)if(!seen.has(id)&&APPS.includes(+id)){if(HIDE.test(old[id].best?.store||''))old[id].best=null;games.push(old[id])}
 games.sort((a,b)=>APPS.indexOf(+a.id)-APPS.indexOf(+b.id));
 fs.writeFileSync(FILE+'.tmp',JSON.stringify({at,games},null,1));fs.renameSync(FILE+'.tmp',FILE);
 console.log(at,games.length,'games updated');
}
const run=()=>update().catch(e=>{console.error('update failed, keeping old prices:',e.message);return e});
if(process.argv.includes('--once'))run().then(e=>{process.exitCode=e?1:0});
else{run();setInterval(run,HOUR);
 const daily=()=>require('./catalog').refresh().catch(e=>console.error('catalog kept as is:',e.message));daily();setInterval(daily,24*HOUR);
 http.createServer((q,s)=>{const u=q.url.split('?')[0];let f={'/':['index.html','text/html'],'/index.html':['index.html','text/html'],'/games.csv':['games.csv','text/csv'],'/prices.json':['prices.json','application/json']}[u];
  if(!f&&/^\/icon-\d+\.png$/.test(u))f=[u.slice(1),'image/png'];
  if(!f&&u==='/app.webmanifest')f=[u.slice(1),'application/manifest+json'];
  if(!f&&/^\/covers(-\d)?\.(jpg|json)$/.test(u))f=[u.slice(1),u.endsWith('jpg')?'image/jpeg':'application/json'];
  if(!f){s.writeHead(404);return s.end()}
  fs.readFile(path.join(__dirname,f[0]),(e,b)=>{s.writeHead(e?503:200,{'Content-Type':f[1]+''+(f[1].startsWith('image')?'':'; charset=utf-8'),'Cache-Control':'no-cache'});s.end(e?'':b)})
 }).listen(process.env.PORT||3000,()=>console.log('ready'))}
