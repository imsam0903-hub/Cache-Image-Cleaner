'use strict';
const byId = id => document.getElementById(id);



const date = at => new Date(at).toLocaleString(document.documentElement.lang);
const outcomes = {error:'error', success:'done', reload_skipped:'reloadSkipped', reload_failed:'reloadFailed'};
let ready = false;
let revision = 0;
async function refresh() {
  const ticket = ++revision;
  const data = await send({type:'DETAIL'});
  if (ticket !== revision) return;
  if (!ready) {
    byId('range').value = String(data.rangeHours);
    byId('origins').value = (Array.isArray(data.exclusions)?data.exclusions:[]).join('\n');
    ready = true;
  }
  const paused = data.enabled && data.pauseUntil > Date.now();
  byId('pauseState').textContent = paused ? tr('paused')+' '+date(data.pauseUntil) : tr(data.enabled?'running':'off');
  for (const b of byId('pauseButtons').children) b.disabled = !data.enabled || (b.dataset.hours === '0' && !paused);
  const count = data.history.length;
  const failed = data.history.filter(row => row.outcome === 'error').length;
  byId('stats').textContent = tr('total')+' '+count+' · '+tr('done')+' '+(count-failed)+' · '+tr('error')+' '+failed;
  byId('log').replaceChildren(...data.history.map(row => {
    const li = document.createElement('li');
    li.textContent = [date(row.at), tr(row.source), tr(outcomes[row.outcome])].join(' · ');
    return li;
  }));
}
function notify(key) { byId('notice').textContent = tr(key); }
async function update(message) {
  try {
    const result = await send(message);
    notify(result.ok ? 'saved' : result.invalid ? 'invalid' : 'scheduleError');
    await refresh();
  } catch(e) { byId('notice').textContent=connectionNotice(e); }
}
byId('pauseButtons').onclick = event => {
  if (event.target.matches('button')) void update({type:'PAUSE',hours:Number(event.target.dataset.hours)});
};
document.querySelector('form').onsubmit = event => {
  event.preventDefault();
  if (!ready) return;
  try {
    const lines = byId('origins').value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const origins = lines.map(value => {
      if (!/^https?:\/\/[^\s/?#@*\\]+\/?$/i.test(value)) throw Error();
      return new URL(value).origin;
    });
    void update({type:'OPTIONS',rangeHours:Number(byId('range').value),exclusions:origins});
  } catch { notify('invalid'); }
};
const reload = () => refresh().catch(e => {byId('notice').textContent=connectionNotice(e);});
chrome.storage.onChanged.addListener(reload);
window.addEventListener('focus',reload);
setInterval(reload,60000);
startLanguage('settings', () => {
  byId('notice').textContent = '';
  void reload();
});
