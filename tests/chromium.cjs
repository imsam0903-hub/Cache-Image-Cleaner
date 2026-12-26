// Opt-in integration: exclusively uses a disposable browser profile + loopback fixtures.
const {chromium}=require('playwright');
const http=require('node:http'),os=require('node:os'),path=require('node:path'),fs=require('node:fs/promises'),assert=require('node:assert/strict');
(async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cache-cleaner-fixture-'));
 const ext=path.join(__dirname,'..'),hits=new Map();
 const srv=http.createServer((req,res)=>{
  if(req.url==='/cached'){hits.set(req.headers.host,(hits.get(req.headers.host)||0)+1);res.setHeader('Cache-Control','public,max-age=86400');res.end('fixture');return;}
  res.setHeader('Cache-Control','no-store');res.setHeader('Set-Cookie','fixture=preserved; Path=/; SameSite=Lax');res.end('<title>Fixture</title>');
 });
 let ctx;
 try {
  await new Promise(r=>srv.listen(0,'0.0.0.0',r));
  const port=srv.address().port, a='http://127.0.0.1:'+port,b='http://127.0.0.2:'+port;
  ctx=await chromium.launchPersistentContext(dir,{headless:true, ignoreDefaultArgs:['--disable-extensions'], executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox','--disable-extensions-except='+ext,'--load-extension='+ext]});
  const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:10000});
  const page=await ctx.newPage(),other=await ctx.newPage();
  for(const [p,o] of [[page,a],[other,b]]) await p.goto(o);
  const fetchBoth=async()=>{for(const p of [page,other]) assert.equal(await p.evaluate(async()=>await (await fetch('/cached')).text()),'fixture');};
  const counts=()=>[hits.get(new URL(a).host),hits.get(new URL(b).host)];
  await fetchBoth();await fetchBoth();assert.deepEqual(counts(),[1,1]);
  // Isolate Chrome's actual HTTP cache implementation independently from toolbar site resolution (covered in regression.cjs).
  await sw.evaluate(o=>chrome.browsingData.remove({origins:[o]},{cache:true}),a);
  await fetchBoth();assert.deepEqual(counts(),[2,1]);
  assert.equal((await ctx.cookies()).length,2);
  const popup=await ctx.newPage();
  await popup.goto(new URL('popup.html',sw.url()).href);
  await popup.waitForFunction(()=>!document.querySelector('#cleanNow').disabled);
  await sw.evaluate(o=>chrome.storage.local.set({exclusions:[o]}),a);
  await popup.locator('#cleanNow').click();
  await popup.waitForFunction(()=>document.querySelector('#lastAttempt').textContent!=='—' && !document.querySelector('#cleanNow').disabled);
  assert.equal(await sw.evaluate(async()=> (await chrome.storage.local.get('lastAttempt')).lastAttempt.outcome),'success');
  await fetchBoth();assert.deepEqual(counts(),[2,2]);
  assert.equal((await ctx.cookies()).length,2);
  console.log('PASS: Chromium popup cleans fixture cache, origin-filtered HTTP cache and exclusions work, cookies persist');
 } finally {if(ctx)await ctx.close();await new Promise(r=>srv.close(r));await fs.rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
