const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const read = n => fs.readFileSync(require('node:path').join(__dirname,'..',n),'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

async function main() {
  let nextPreference, redraw = 0;
  const one = {};
  const lang = vm.createContext({
    document:{documentElement:{},getElementById:()=>null,querySelectorAll:()=>[one]},
    translations:{en:{title:'English'},ko:{title:'Korean'}},
    chrome:{i18n:{getUILanguage:()=> 'ko-KR'},storage:{
      onChanged:{addListener(f){this.fn=f;}},local:{get:()=>new Promise(r=>{nextPreference=r;})}}},
    Intl, count:()=>{redraw++},
  });
  one.dataset={msg:'title'};
  vm.runInContext(read('language.js')+"\nstartLanguage('title',count);",lang);
  assert.equal(redraw,1,'UI must render before storage resolves');
  assert.equal(one.textContent,'Korean');
  await tick();
  lang.chrome.storage.onChanged.fn({language:{newValue:'en'}},'local');
  nextPreference({language:'ko'});
  await tick();
  assert.equal(one.textContent,'English','stale preference must not undo a later change');

  // Exercise the shipped popup controller with an unavailable worker, followed by recovery.
  const nodes=new Map();
  const node=id=>{
    if(!nodes.has(id)) nodes.set(id,{textContent:'',hidden:true,disabled:true,dataset:{},
      classList:{add(){},remove(){},toggle(){}},setAttribute(){},addEventListener(){}});
    return nodes.get(id);
  };
  let statuses=0, interval, now=1000;
  class Clock extends Date {static now(){return now;}}
  const popup = vm.createContext({
    document:{getElementById:node,documentElement:{lang:'ko'}},
    chrome:{runtime:{id:'test',getManifest:()=>({version:'3.1.1'})},storage:{onChanged:{addListener(){}}}},
    Date:Clock, Intl, console:{debug(){}}, setInterval:fn=>{interval=fn;},
    tr:s=>s, startLanguage:(_,draw)=>draw(), connectionNotice:()=> 'retry available',
    send:async m=>{
      if(m.type==='SITE')return {site:{origin:'https://example.com'},excluded:false};
      if(++statuses===1) throw Error('disconnected');
      return {s:{enabled:true,intervalHours:3},next:now+100000,busy:false};
    },
  });
  vm.runInContext(read('popup.js'),popup);
  await tick();
  assert.equal(node('reconnect').hidden,false);
  assert.equal(node('notice').textContent,'retry available');
  assert.equal(node('cleanNow').disabled,true);
  now+=2600;
  interval();
  await tick();
  assert.equal(statuses,2);
  assert.equal(node('reconnect').hidden,true);
  assert.equal(node('cleanNow').disabled,false);
  assert.equal(node('cleanSite').disabled,false);
  assert.equal(node('notice').textContent,'');
  console.log('PASS: stalled language storage, stale response, automatic popup reconnection');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
