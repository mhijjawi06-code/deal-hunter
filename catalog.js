// Builds games.csv for search: paid, non-VR Steam games, most popular first, with prices.
// Popularity and prices: steamspy.com (at most one "all" page a minute). Names of real games: github.com/jsnli/SteamAppIDList
const fs=require('fs'),path=require('path'),DIR=process.env.CATALOG_DIR||path.join(__dirname,'cache'),OUT=path.join(__dirname,'games.csv');
const UA='PriceCheckClient/1.0',SPY='https://steamspy.com/api.php?request=',wait=ms=>new Promise(r=>setTimeout(r,ms));
const file=n=>path.join(DIR,n+'.json'),read=n=>{try{return JSON.parse(fs.readFileSync(file(n),'utf8'))}catch{return null}};
async function grab(name,url){const r=await fetch(url,{headers:{'User-Agent':UA},signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error(`${r.status} ${url}`);const d=await r.json();fs.mkdirSync(DIR,{recursive:true});fs.writeFileSync(file(name),JSON.stringify(d));return Object.keys(d).length}
const ADULT=/hentai|\bsex|\bporn|\bnsfw|\berotic|\bnude|\bnaked|\bnudity|\bmilf|\bfuck|\bfutanari|\bboobs?\b|\btits\b|\bhorny|\bbdsm|\bstrip(per|club| poker)|\bsuccubus|\bfemboy|\bwaifu|\blewd|\borgasm|\bbrothel|18\+|\badults? only/i;
const VR=/\bVF?R\b|\bvirtual reality\b|^(Arizona Sunshine|The Walking Dead: Saints & Sinners|Moss|Pistol Whip|Synth Riders|Into the Radius|Job Simulator|Vacation Simulator|Vertigo( 2| Remastered)?$|Contractors|Zero Caliber|Onward$|Budget Cuts|Until You Fall|Red Matter|Medal of Honor.*Above and Beyond|Hubris$|Ghosts of Tabor|Walkabout Mini Golf|Ragnarock$|Audioshield|GORN|The Thrill of the Fight|Hellsplit|Sairento|Raw Data$|Espire|A Fisherman.s Tale|I Expect You To Die|Half-Life: Alyx|Boneworks|Bonelab|Beat Saber|Gorilla Tag|Pavlov|Blade and Sorcery)/i;
// new hits that the source lists last; fetched one by one
const NEW=[1808500,2807960,3405690,3527290,3241660,3164500,1030300,1903340,3017860,2622380,3472040,1285190,1771300,3606480,4435490,2651280,2531310,2909400];
async function extra(){const o={};for(const id of NEW){try{const r=await fetch(SPY+'appdetails&appid='+id,{headers:{'User-Agent':UA},signal:AbortSignal.timeout(20000)});if(r.ok)o[id]=await r.json()}catch(e){console.error(id,e.message)}await wait(1300)}
 fs.mkdirSync(DIR,{recursive:true});fs.writeFileSync(file('extra'),JSON.stringify(o));return Object.keys(o).length}
function build(){
 const names=new Map((read('names')||[]).map(g=>[String(g.appid),g.name])),vr=read('vronly')||{},all={};
 for(let i=0;i<150;i++)Object.assign(all,read('p'+i)||{})
 Object.assign(all,read('top')||{},read('extra')||{});
 const rows=[];
 for(const [id,g] of Object.entries(all)){
  const base=+g.initialprice,price=+g.price,name=String(names.get(id)||'').replace(/[™®]/g,'').replace(/\s+/g,' ').trim();
  // new games have few recorded reviews, so yesterday's peak player count is counted too
  const score=(+g.positive||0)+(+g.negative||0)+(+g.ccu||0)*5;
  if(!name||id==='999999'||!(base>0)||g.price==null||!(price>=0)||score<50||id in vr||VR.test(name)||ADULT.test(name))continue;
  rows.push([score,id,price,base,name]);
 }
 if(rows.length<500)throw Error('catalog too small: '+rows.length);
 rows.sort((a,b)=>b[0]-a[0]);
 fs.writeFileSync(OUT+'.tmp',rows.map(r=>r.slice(1).join(',')).join('\n')+'\n');fs.renameSync(OUT+'.tmp',OUT);
 console.log('catalog:',rows.length,'games');
}
async function refresh(pages=90){
 await grab('names','https://raw.githubusercontent.com/jsnli/steamappidlist/master/data/games_appid.json');
 await grab('vronly',SPY+'tag&tag=VR+Only');await wait(1500);await grab('top',SPY+'top100in2weeks');await wait(1500);await extra();
 for(let i=0;i<pages;i++){await wait(61000);try{if(!await grab('p'+i,SPY+'all&page='+i))break}catch(e){console.error('page',i,e.message)}}
 build();
}
module.exports={refresh};
if(require.main===module)process.argv.includes('--build')?build():process.argv.includes('--extra')?extra().then(build):refresh().catch(e=>{console.error(e.message);process.exitCode=1});
