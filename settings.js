'use strict';
const byId = id => document.getElementById(id);

const versionEl = byId('version');
if (versionEl) {
  const v = chrome.runtime.getManifest?.().version;
  if (v) versionEl.textContent = 'v' + v;
}

const date = at => new Date(at).toLocaleString(document.documentElement.lang);
const outcomes = {error:'error', success:'done', reload_skipped:'reloadSkipped', reload_failed:'reloadFailed'};
const badgeClass = outcome => outcome === 'success' ? 'ok' : outcome === 'error' ? 'err' : 'warn';
let ready = false;
let revision = 0;
let reviewing = false;
async function maybeShowReview(available) {
  if (!available || reviewing || document.visibilityState !== 'visible') return;
  reviewing = true;
  try {
    if ((await send({type:'CLAIM_REVIEW'})).show) byId('reviewOffer').hidden = false;
  } catch { /* An optional link must never block the settings page. */ }
  finally { reviewing = false; }
}
byId('dismissReview').onclick = () => { byId('reviewOffer').hidden = true; };
byId('reviewLink').onclick = () => { byId('reviewOffer').hidden = true; };

async function refresh() {
  const ticket = ++revision;
  const data = await send({type:'DETAIL'});
  if (ticket !== revision) return;
  if (!ready) {
    byId('range').value = String(data.rangeHours);
    byId('origins').value = (Array.isArray(data.exclusions) ? data.exclusions : []).join('\n');
    ready = true;
  }
  void maybeShowReview(data.reviewAvailable);
  const paused = data.enabled && data.pauseUntil > Date.now();
  byId('pauseState').textContent = paused ? tr('paused') + ' ' + date(data.pauseUntil) : tr(data.enabled ? 'running' : 'off');
  for (const b of byId('pauseButtons').children) b.disabled = !data.enabled || (b.dataset.hours === '0' && !paused);
  const count = data.history.length;
  const failed = data.history.filter(row => row.outcome === 'error').length;
  byId('stats').textContent = tr('total') + ' ' + count + ' · ' + tr('done') + ' ' + (count - failed) + ' · ' + tr('error') + ' ' + failed;
  byId('clearHistory').disabled = count === 0;
  byId('emptyHistory').hidden = count > 0;
  byId('log').replaceChildren(...data.history.map(row => {
    const li = document.createElement('li');
    const meta = document.createElement('span');
    meta.className = 'log-meta';
    meta.textContent = date(row.at) + ' · ' + tr(row.source);
    const badge = document.createElement('span');
    badge.className = 'badge ' + badgeClass(row.outcome);
    badge.textContent = tr(outcomes[row.outcome] || 'none');
    li.append(meta, badge);
    return li;
  }));
}

function notify(key) { byId('notice').textContent = tr(key); }

async function update(message, successKey = 'saved') {
  try {
    const result = await send(message);
    notify(result.ok ? successKey : result.invalid ? 'invalid' : 'scheduleError');
    if (result.ok && message.type === 'OPTIONS') {
      byId('origins').value = [...new Set(message.exclusions)].join('\n');
    }
    await refresh();
  } catch (e) { byId('notice').textContent = connectionNotice(e); }
}

byId('pauseButtons').onclick = event => {
  if (event.target.matches('button')) void update({type:'PAUSE', hours:Number(event.target.dataset.hours)});
};

byId('clearHistory').onclick = () => {
  void update({type:'CLEAR_HISTORY'}, 'historyCleared');
};

byId('optionsForm').onsubmit = event => {
  event.preventDefault();
  if (!ready) return;
  try {
    const lines = byId('origins').value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (lines.length > 100) throw Error();
    const origins = lines.map(value => {
      if (/[*\s]/.test(value)) throw Error();
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw Error();
      return url.origin;
    });
    void update({type:'OPTIONS', rangeHours:Number(byId('range').value), exclusions:[...new Set(origins)]});
  } catch { notify('invalid'); }
};

const reload = () => refresh().catch(e => { byId('notice').textContent = connectionNotice(e); });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.keys(changes).some(k => k !== 'language')) {
    if (changes.exclusions) ready = false;
    void reload();
  }
});
window.addEventListener('focus', reload);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void reload(); });
setInterval(reload, 60000);
startLanguage('settings', () => {
  byId('notice').textContent = '';
  void reload();
});
