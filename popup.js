'use strict';
const $=id=>document.getElementById(id);

const enabled=$('enabled'), interval=$('interval'), now=$('cleanNow'), siteButton=$('cleanSite'), toggleExclude=$('toggleExclude');
let site=null, siteExcluded=false, pending=false, saving=false, loaded=false, refreshSeq=0;
let refreshing=null, connectionFailed=false, lastBusy=false, siteSeq=0;
let actionDiagnostic='', statusDiagnostic='', watchResultSince=0;
let reconnectAt=0, reconnectDelay=1000, localized=false;
async function refreshAfterAction(){if(refreshing)await refreshing;return refresh();}
const reconnect=$('reconnect');

const versionEl=$('version');
if(versionEl){const v=chrome.runtime.getManifest?.().version;if(v)versionEl.textContent='v'+v;}

function date(n){return Number.isFinite(n)&&n>0?new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'short',timeStyle:'short'}).format(new Date(n)):tr('none');}
const openSettings=()=>chrome.runtime.openOptionsPage();
$('settings').onclick=openSettings;
$('settingsLink').onclick=openSettings;

const outcomes={unknown:'resultUnknown',excluded:'excluded',success:'done',error:'error',reload_skipped:'reloadSkipped',reload_failed:'reloadFailed',site_changed:'siteChanged',site_unavailable:'siteUnavailable',busy:'busy'};
function outcome(k){return tr(outcomes[k]||'none');}
function outcomeState(k, busy){
  if(busy)return 'warn';
  if(k==='success')return 'ok';
  if(k==='error')return 'error';
  if(k==='reload_failed'||k==='reload_skipped'||k==='excluded')return 'warn';
  return '';
}
const diagnosticCodes=new Set([
  'TIMEOUT','MESSAGE_FAILED','NO_RESPONSE','INVALID_STATUS','WORKER_STATUS','WORKER_CLEAN_NOW','WORKER_CLEAN_SITE',
  'SETTINGS_UNAVAILABLE','INVALID_SETTINGS','PROGRESS_SAVE_FAILED','CACHE_API_FAILED','HISTORY_SAVE_FAILED',
  'TAB_CHANGED','TAB_RELOAD_UNCONFIRMED','UNCONFIRMED_RUN'
]);
function showDiagnostic(){
  const code=actionDiagnostic||statusDiagnostic;
  $('diagnostic').hidden=!diagnosticCodes.has(code);
  $('diagnosticText').value=diagnosticCodes.has(code)?'CacheCleaner '+versionEl.textContent+' | '+code:'';
}
$('copyDiagnostic').onclick=async ()=>{
  const input=$('diagnosticText');
  input.focus(); input.select();
  try{
    if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(input.value);
    else if(!document.execCommand('copy'))throw new Error('copy');
    $('notice').textContent=tr('copied');
  }catch{ $('notice').textContent=tr('selectCopy'); }
};
function controls(busy=lastBusy){
  enabled.disabled=!loaded||saving;
  interval.disabled=!loaded||saving||!enabled.checked;
  now.disabled=!loaded||pending||busy;
  siteButton.disabled=!loaded||pending||busy||!site||siteExcluded;
  toggleExclude.disabled=!loaded||saving||pending||!site;
  $('retry').disabled=saving;
}
function renderSite(){
  const originEl=$('siteStatus');
  if(site){
    originEl.textContent=site.origin.replace(/^https?:\/\//,'');
    originEl.title=site.origin;
    originEl.classList.add('active');
    toggleExclude.hidden=false;
    toggleExclude.textContent=tr(siteExcluded?'includeSite':'excludeSite');
    toggleExclude.classList.toggle('excluded',siteExcluded);
  }else{
    originEl.textContent=tr('siteUnavailable');
    originEl.title='';
    originEl.classList.remove('active');
    toggleExclude.hidden=true;
  }
}
function refresh(){
  if(refreshing)return refreshing;
  refreshing=readStatus().finally(()=>{refreshing=null;});
  return refreshing;
}
async function readStatus(){
  const seq=++refreshSeq;
  try{
    const d=await send({type:'STATUS'});
    if(seq!==refreshSeq)return;
    if(!d.s || typeof d.s.enabled!=='boolean')throw new Error('INVALID_STATUS');
    loaded=true;lastBusy=!!d.busy;
    if(connectionFailed||$('notice').textContent===tr('connecting')){$('notice').textContent='';connectionFailed=false;}
    reconnect.hidden=true;
    reconnectDelay=1000; reconnectAt=0;
    if(!saving){enabled.checked=d.s.enabled;interval.value=String(d.s.intervalHours);}
    const resEl=$('lastResult');
    const visible=d.cleanupPending ? {...d.cleanupPending,outcome:'unknown',diagnostic:'UNCONFIRMED_RUN'} : d.lastAttempt;
    resEl.textContent=d.busy?tr(d.cleanupPending?.at < Date.now()-6000?'stillWorking':'busy'):outcome(visible?.outcome);
    resEl.dataset.state=outcomeState(visible?.outcome,d.busy);
    $('lastAttempt').textContent=date(visible?.at);
    if(watchResultSince && !d.busy && !d.cleanupPending && visible?.at>=watchResultSince){
      watchResultSince=0;
      actionDiagnostic=visible.diagnostic||'';
      $('notice').textContent=outcome(visible.outcome);
    }
    statusDiagnostic=!d.busy && visible?.diagnostic;
    showDiagnostic();
    $('lastRun').textContent=date(d.lastSuccessfulCleanupAt);
    $('nextRun').textContent=!d.s.enabled?tr('off'):d.s.pauseUntil>Date.now()?tr('paused')+' '+date(d.s.pauseUntil):!d.next?tr('unknown'):d.next<=Date.now()?tr('waiting'):date(d.next);
    $('scheduleError').hidden=!(d.s.enabled&&(d.scheduleFailed||!d.next));
    $('retry').hidden=$('scheduleError').hidden;
    controls(d.busy);
  }catch(e){
    if(seq!==refreshSeq)return;
    loaded=false;connectionFailed=true;controls();reconnect.hidden=false;
    reconnectAt=Date.now()+reconnectDelay; reconnectDelay=Math.min(15000,reconnectDelay*2);
    statusDiagnostic=e.message;showDiagnostic();
    $('notice').textContent=connectionNotice(e);
    console.debug?.('[Cache Cleaner] STATUS',e);
  }
}
async function refreshSite(){
  const siteTicket=++siteSeq;
  await Promise.all([refresh(),(async()=>{
    try{
      const r=await send({type:'SITE'});
      if(siteTicket!==siteSeq)return;
      site=r.site||null;
      siteExcluded=!!r.excluded;
    }catch(e){
      if(siteTicket!==siteSeq)return;
      site=null;siteExcluded=false;
      console.debug?.('[Cache Cleaner] SITE',e);
    }
    renderSite();
    controls();
  })()]);
}
async function save(retry=false){
  if(saving)return;saving=true;controls();
  try{
    const r=await send(retry?{type:'RETRY'}:{type:'SAVE',enabled:enabled.checked,intervalHours:Number(interval.value)});
    $('notice').textContent=tr(r.ok?'saved':'scheduleError');
  }catch(e){$('notice').textContent=connectionNotice(e);}
  finally{saving=false;await refreshAfterAction();}
}
async function flipExclude(){
  if(saving||pending||!site)return;
  saving=true;controls();
  try{
    const r=await send({type:'TOGGLE_EXCLUDE',origin:site.origin});
    if(r.full){$('notice').textContent=tr('exclusionsFull');}
    else if(r.ok){
      siteExcluded=!!r.excluded;
      renderSite();
      $('notice').textContent=tr(siteExcluded?'excluded':'saved');
    }else{$('notice').textContent=tr('invalid');}
  }catch(e){$('notice').textContent=connectionNotice(e);}
  finally{saving=false;controls();}
}
async function run(isSite){
  if(pending||!loaded)return;pending=true;controls(true);actionDiagnostic='';showDiagnostic();$('notice').textContent=tr('busy');
  const startedAt=Date.now();watchResultSince=0;
  const timer=setTimeout(()=>{$('notice').textContent=tr('stillWorking');},6000);
  try{
    const r=await send(isSite?{type:'CLEAN_SITE',site}:{type:'CLEAN_NOW'});
    actionDiagnostic=r.diagnostic || '';
    $('notice').textContent=outcome(r.outcome)+(r.saveFailed?' '+tr('saveFailed'):'');
  }catch(e){watchResultSince=startedAt;actionDiagnostic=e.message;$('notice').textContent=tr('resultUnknown');}
  finally{clearTimeout(timer);showDiagnostic();if(refreshing)await refreshing;pending=false;await refreshSite();}
}
enabled.addEventListener('change',()=>save());
interval.addEventListener('change',()=>save());
$('retry').addEventListener('click',()=>save(true));
now.addEventListener('click',()=>run(false));
siteButton.addEventListener('click',()=>run(true));
toggleExclude.addEventListener('click',()=>flipExclude());
reconnect.onclick=()=>{reconnectAt=0;void refreshSite();};
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local' && Object.keys(changes).some(k=>k!=='language'))void refreshSite();});
startLanguage('title', () => {
  $('settings').title=tr('settings');
  $('settings').setAttribute('aria-label',tr('settings'));
  $('safePill').title=tr('safeDetail');
  if(!localized){ $('notice').textContent=tr('connecting'); localized=true; }
  void refreshSite();
});
setInterval(()=>{
  if(pending||saving||!chrome.runtime?.id)return;
  if(connectionFailed){if(Date.now()>=reconnectAt&&!refreshing)void refreshSite();}
  else void refresh();
},2500);
