'use strict';
const $=id=>document.getElementById(id);

const enabled=$('enabled'), interval=$('interval'), now=$('cleanNow'), siteButton=$('cleanSite');
let site=null, pending=false, saving=false, loaded=false, refreshSeq=0;
const send=async m=>{const r=await chrome.runtime.sendMessage(m);if(!r||r.failed)throw new Error('request failed');return r;};

function date(n){return Number.isFinite(n)&&n>0?new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'short',timeStyle:'short'}).format(new Date(n)):tr('none');}
$('settings').onclick=()=>chrome.runtime.openOptionsPage();
const outcomes={excluded:'excluded',success:'done',error:'error',reload_skipped:'reloadSkipped',reload_failed:'reloadFailed',site_changed:'siteChanged',site_unavailable:'siteUnavailable',busy:'busy'};
function outcome(k){return tr(outcomes[k]||'none');}
function controls(busy=false){enabled.disabled=!loaded||saving;interval.disabled=!loaded||saving||!enabled.checked;now.disabled=!loaded||pending||busy;siteButton.disabled=!loaded||pending||busy||!site;$('retry').disabled=saving;}
async function refresh(){
  const seq=++refreshSeq;
  try{const d=await send({type:'STATUS'});if(seq!==refreshSeq)return;loaded=true;
    if(!saving){enabled.checked=d.s.enabled;interval.value=String(d.s.intervalHours);}
    $('lastResult').textContent=d.busy?tr('busy'):outcome(d.lastAttempt?.outcome);
    $('lastRun').textContent=date(d.lastSuccessfulCleanupAt);
    $('nextRun').textContent=!d.s.enabled?tr('off'):d.s.pauseUntil>Date.now()?tr('paused')+' '+date(d.s.pauseUntil):!d.next?tr('unknown'):d.next<=Date.now()?tr('waiting'):date(d.next);
    $('scheduleError').hidden=!(d.s.enabled&&(d.scheduleFailed||!d.next));$('retry').hidden=$('scheduleError').hidden;
    controls(d.busy);
  }catch{if(seq!==refreshSeq)return;loaded=false;controls();$('notice').textContent=tr('connectionError');}
}
async function refreshSite(){try{site=(await send({type:'SITE'})).site;$('siteStatus').textContent=site?site.origin:tr('siteUnavailable');}catch{site=null;$('siteStatus').textContent=tr('siteUnavailable');}await refresh();}
async function save(retry=false){if(saving)return;saving=true;controls();try{const r=await send(retry?{type:'RETRY'}:{type:'SAVE',enabled:enabled.checked,intervalHours:Number(interval.value)});$('notice').textContent=tr(r.ok?'saved':'scheduleError');}catch{$('notice').textContent=tr('connectionError');}finally{saving=false;await refresh();}}
async function run(isSite){if(pending||!loaded)return;pending=true;controls(true);$('notice').textContent=tr('busy');let timer;
  try{const r=await Promise.race([send(isSite?{type:'CLEAN_SITE',site}:{type:'CLEAN_NOW'}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('timeout')),30000);})]);$('notice').textContent=outcome(r.outcome)+(r.saveFailed?' '+tr('saveFailed'):'');}
  catch{$('notice').textContent=tr('resultUnknown');}
  finally{clearTimeout(timer);pending=false;await refreshSite();}
}
enabled.addEventListener('change',()=>save());interval.addEventListener('change',()=>save());$('retry').addEventListener('click',()=>save(true));now.addEventListener('click',()=>run(false));siteButton.addEventListener('click',()=>run(true));
chrome.storage.onChanged.addListener((_,area)=>{if(area==='local')void refresh();});
startLanguage('title', () => {
  $('notice').textContent = pending ? tr('busy') : '';
  void refreshSite();
});
setInterval(()=>void refresh(),2000);
