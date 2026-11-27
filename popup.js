'use strict';
const $=id=>document.getElementById(id);

const enabled=$('enabled'), interval=$('interval'), now=$('cleanNow'), siteButton=$('cleanSite');
let site=null, pending=false, saving=false, loaded=false, refreshSeq=0;
let refreshing=null, connectionFailed=false, lastBusy=false;
async function refreshAfterAction(){if(refreshing)await refreshing;return refresh();}
const reconnect=$('reconnect');

function date(n){return Number.isFinite(n)&&n>0?new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'short',timeStyle:'short'}).format(new Date(n)):tr('none');}
$('settings').onclick=()=>chrome.runtime.openOptionsPage();
const outcomes={excluded:'excluded',success:'done',error:'error',reload_skipped:'reloadSkipped',reload_failed:'reloadFailed',site_changed:'siteChanged',site_unavailable:'siteUnavailable',busy:'busy'};
function outcome(k){return tr(outcomes[k]||'none');}
function controls(busy=lastBusy){enabled.disabled=!loaded||saving;interval.disabled=!loaded||saving||!enabled.checked;now.disabled=!loaded||pending||busy;siteButton.disabled=!loaded||pending||busy||!site;$('retry').disabled=saving;}
function refresh(){
  if(refreshing)return refreshing;
  refreshing=readStatus().finally(()=>{refreshing=null;});
  return refreshing;
}
async function readStatus(){
  const seq=++refreshSeq;
  try{const d=await send({type:'STATUS'});if(seq!==refreshSeq)return;if(!d.s || typeof d.s.enabled!=='boolean')throw new Error('INVALID_STATUS');loaded=true;lastBusy=!!d.busy;
    if(connectionFailed){$('notice').textContent='';connectionFailed=false;} reconnect.hidden=true;
    if(!saving){enabled.checked=d.s.enabled;interval.value=String(d.s.intervalHours);}
    $('lastResult').textContent=d.busy?tr('busy'):outcome(d.lastAttempt?.outcome);
    $('lastRun').textContent=date(d.lastSuccessfulCleanupAt);
    $('nextRun').textContent=!d.s.enabled?tr('off'):d.s.pauseUntil>Date.now()?tr('paused')+' '+date(d.s.pauseUntil):!d.next?tr('unknown'):d.next<=Date.now()?tr('waiting'):date(d.next);
    $('scheduleError').hidden=!(d.s.enabled&&(d.scheduleFailed||!d.next));$('retry').hidden=$('scheduleError').hidden;
    controls(d.busy);
  }catch(e){if(seq!==refreshSeq)return;loaded=false;connectionFailed=true;controls();reconnect.hidden=false;$('notice').textContent=connectionNotice(e);console.error('[Cache Cleaner] STATUS',e);}
}
async function refreshSite(){await Promise.all([refresh(),(async()=>{try{site=(await send({type:'SITE'})).site;$('siteStatus').textContent=site?site.origin:tr('siteUnavailable');}catch(e){site=null;$('siteStatus').textContent=tr('siteUnavailable');console.warn('[Cache Cleaner] SITE',e);} controls();})()]);}
async function save(retry=false){if(saving)return;saving=true;controls();try{const r=await send(retry?{type:'RETRY'}:{type:'SAVE',enabled:enabled.checked,intervalHours:Number(interval.value)});$('notice').textContent=tr(r.ok?'saved':'scheduleError');}catch(e){$('notice').textContent=connectionNotice(e);}finally{saving=false;await refreshAfterAction();}}
async function run(isSite){if(pending||!loaded)return;pending=true;controls(true);$('notice').textContent=tr('busy');let timer;
  try{const r=await Promise.race([send(isSite?{type:'CLEAN_SITE',site}:{type:'CLEAN_NOW'}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('timeout')),30000);})]);$('notice').textContent=outcome(r.outcome)+(r.saveFailed?' '+tr('saveFailed'):'');}
  catch{$('notice').textContent=tr('resultUnknown');}
  finally{clearTimeout(timer);if(refreshing)await refreshing;pending=false;await refreshSite();}
}
enabled.addEventListener('change',()=>save());interval.addEventListener('change',()=>save());$('retry').addEventListener('click',()=>save(true));now.addEventListener('click',()=>run(false));siteButton.addEventListener('click',()=>run(true));
reconnect.onclick=()=>void refreshSite();
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local' && Object.keys(changes).some(k=>k!=='language'))void refresh();});
startLanguage('title', () => {
  $('notice').textContent = pending ? tr('busy') : '';
  void refreshSite();
});
setInterval(()=>{if(!pending&&!saving)void refresh();},5000);
