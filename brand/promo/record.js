const {chromium}=require('playwright');const fs=require('fs');const {execFileSync}=require('child_process');
const OUT='/tmp/claude-0/s/572807985062/scratchpad/promo/';fs.mkdirSync(OUT,{recursive:true});
const TH='/tmp/claude-0/s/572807985062/scratchpad/three/package/';
(async()=>{const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']});
for(const [name,q] of JSON.parse(process.argv[2])){
  const dir=OUT+name+'/';fs.rmSync(dir,{recursive:true,force:true});
  const ctx=await b.newContext({viewport:{width:1080,height:1920},recordVideo:{dir,size:{width:1080,height:1920}}});
  await ctx.route('https://cdn.jsdelivr.net/npm/three@0.187.0/**',r=>{const f=TH+r.request().url().split('three@0.187.0/')[1];fs.existsSync(f)?r.fulfill({path:f,contentType:'text/javascript'}):r.abort()});
  const t0=Date.now();const p=await ctx.newPage();const errs=[];p.on('pageerror',x=>errs.push(x.message));
  await p.goto('http://localhost:8769/_promo/'+q);
  await p.waitForFunction(()=>document.title==='GO',null,{timeout:90000,polling:50});const go=(Date.now()-t0)/1000;
  await p.waitForFunction(()=>document.title==='END',null,{timeout:90000,polling:100});const end=(Date.now()-t0)/1000;
  await p.waitForTimeout(300);await ctx.close();
  const webm=fs.readdirSync(dir).find(f=>f.endsWith('.webm'));
  fs.writeFileSync(dir+'times.json',JSON.stringify({go,end,webm:dir+webm}));
  console.log(name,'go',go.toFixed(2),'end',end.toFixed(2),'errors',errs.slice(0,3));
}
await b.close()})();
