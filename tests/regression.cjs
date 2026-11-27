const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const read=f=>fs.readFileSync(require('node:path').join(__dirname,'..',f),'utf8');
const clone=o=>JSON.parse(JSON.stringify(o));
async function main(){
 const event=()=>({addListener(f){this.fn=f;}});
 let data={},alarm=null,alarmError=false, removals=[],hold=null;
 const id='abcdefghijklmnopabcdefghijklmnop',base='chrome-extension://'+id+'/';
 const chrome={storage:{local:{async get(k){if(Array.isArray(k))return Object.fromEntries(k.filter(x=>x in data).map(x=>[x,data[x]]));return clone({...k,...Object.fromEntries(Object.keys(k).filter(x=>x in data).map(x=>[x,data[x]]))});},async set(o){Object.assign(data,clone(o));},async remove(a){a.forEach(k=>delete data[k]);}},onChanged:event()},runtime:{id,getURL:p=>base+p,onInstalled:event(),onStartup:event(),onMessage:event()},alarms:{onAlarm:event(),async getAll(){if(alarmError)throw Error('simulated alarm error');return alarm?[alarm]:[];},async create(name,o){alarm={name,scheduledTime:o.when,periodInMinutes:o.periodInMinutes};},async clear(){alarm=null;}},tabs:{async query(){return [{id:1,url:'https://example.com/page'}];},async reload(){}},browsingData:{async remove(o,t){removals.push(clone({o,t}));if(hold)await hold;}}};
 const ctx=vm.createContext({chrome,URL,console:{error(){},warn(){}},Date});vm.runInContext(read('background.js'),ctx);
 const request=(m,s={id,url:base+'popup.html'})=>new Promise((res,rej)=>{const t=setTimeout(()=>rej(Error('no reply '+m.type)),1500);chrome.runtime.onMessage.fn(m,s,r=>{clearTimeout(t);res(clone(r));});});
 await delay(10);
 let r=await request({type:'STATUS'});assert.equal(r.s.enabled,false);assert.equal(r.next,null);
 r=await request({type:'STATUS'},{id,origin:base.slice(0,-1)});assert.equal(r.s.enabled,false);
 r=await request({type:'STATUS'},{id,url:'https://evil.example/'});assert.equal(r.code,'UNTRUSTED_SENDER');
 alarmError=true;r=await request({type:'STATUS'});assert.equal(r.scheduleFailed,true);assert.equal(r.s.enabled,false);alarmError=false;
 r=await request({type:'SAVE',enabled:true,intervalHours:3});assert.equal(r.ok,true);assert.equal(alarm.periodInMinutes,180);
 alarm=null;r=await request({type:'STATUS'});assert.ok(r.next);assert.equal(alarm.periodInMinutes,180);
 r=await request({type:'PAUSE',hours:1});assert.equal(r.ok,true);assert.ok(data.pauseUntil>Date.now());
 r=await request({type:'PAUSE',hours:0});assert.equal(r.ok,true);assert.equal(data.pauseUntil,0);
 r=await request({type:'OPTIONS',rangeHours:24,exclusions:['https://other.example']});assert.equal(r.ok,true);
 r=await request({type:'CLEAN_NOW'});assert.equal(r.outcome,'success');assert.deepEqual(removals.at(-1).t,{cache:true});assert.deepEqual(removals.at(-1).o.excludeOrigins,['https://other.example']);
 r=await request({type:'SITE'});const site=r.site;assert.equal(site.origin,'https://example.com');r=await request({type:'CLEAN_SITE',site});assert.equal(r.outcome,'success');assert.deepEqual(removals.at(-1).o.origins,['https://example.com']);
 let release;hold=new Promise(res=>release=res);const first=request({type:'CLEAN_NOW'});await delay(5);r=await request({type:'CLEAN_NOW'});assert.equal(r.outcome,'busy');release();await first;hold=null;
 r=await request({type:'DETAIL'});assert.equal(r.history.length,3);data.history=null;r=await request({type:'DETAIL'});assert.deepEqual(r.history,[]);
 data.exclusions=null;const n=removals.length;r=await request({type:'CLEAN_NOW'});assert.equal(r.outcome,'error');assert.equal(removals.length,n);
 data={lastRunAt:123456,lastRunResult:'success'};await chrome.runtime.onInstalled.fn({reason:'update'});assert.equal(data.lastSuccessfulCleanupAt,123456);
 // Read retries; mutating requests never retried.
 let calls=0;const api={runtime:{lastError:null,sendMessage(m,cb){calls++;api.runtime.lastError=calls===1?{message:'simulated disconnect'}:null;cb({ok:true});api.runtime.lastError=null;}}};
 const client=vm.createContext({chrome:api,console:{warn(){},error(){}},setTimeout,clearTimeout});vm.runInContext(read('client.js'),client);
 r=await vm.runInContext("send({type:'STATUS'})",client);assert.equal(r.ok,true);assert.equal(calls,2);calls=0;await assert.rejects(vm.runInContext("send({type:'CLEAN_NOW'})",client));assert.equal(calls,1);
 console.log('PASS: status, sender checks, alarm failure/recovery, save/pause/resume, cache-only scope, exclusions, current site, concurrency, history, invalid settings, migration, read retries, no mutation retry');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
