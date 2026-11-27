'use strict';
const ALARM = 'scheduled-cache-cleanup';
const HOURS = [1, 3, 6, 12, 24, 168];
const DEFAULTS = {enabled: false, intervalHours: 24, pauseUntil: 0, rangeHours: 0, exclusions: []};
const local = chrome.storage.local;
const validHours = n => HOURS.includes(n) ? n : 24;
let scheduleTail = Promise.resolve();
let active = null;
async function settings() {
  const s = await local.get(DEFAULTS);
  return {...s, enabled: s.enabled === true, intervalHours: validHours(s.intervalHours)};
}
function ensureSchedule() {
  const run = scheduleTail.catch(() => {}).then(async () => {
    try {
      const s = await settings();
      const a = await chrome.alarms.get(ALARM);
      const minutes = s.intervalHours * 60;
      const paused = s.pauseUntil > Date.now();
      if (!s.enabled) {
        if (a) await chrome.alarms.clear(ALARM);
      } else if (!a || a.periodInMinutes !== minutes || (paused && Math.abs(a.scheduledTime - s.pauseUntil) > 1000)) {
        await chrome.alarms.create(ALARM, {when: paused ? s.pauseUntil : Date.now() + minutes * 60000, periodInMinutes: minutes});
        // Chrome 111 supports promise creation; verify the actual registration.
        const next = await chrome.alarms.get(ALARM);
        if (!next || next.periodInMinutes !== minutes) throw new Error('alarm not registered');
      }
      await local.set({scheduleFailed: false});
      return true;
    } catch (e) {
      console.error('Schedule failure', e);
      try { await local.set({scheduleFailed: true}); } catch (_) {}
      return false;
    }
  });
  scheduleTail = run;
  return run;
}
async function getActiveSite() {
  const [t] = await chrome.tabs.query({active: true, lastFocusedWindow: true});
  if (!Number.isInteger(t?.id) || !t.url || t.pendingUrl) return null;
  const u = new URL(t.url);
  if (!['https:', 'http:'].includes(u.protocol)) return null;
  return {tabId: t.id, url: t.url, origin: u.origin};
}
const same = (a,b) => !!a && !!b && a.tabId === b.tabId && a.url === b.url;
async function record(source, outcome) {
  const at = Date.now();
  const data = {lastAttempt: {at, source, outcome}};
  if (['success','reload_failed','reload_skipped'].includes(outcome)) {
    data.lastSuccessfulCleanupAt = at;
    if (source !== 'site') data.lastFullCleanupAt = at;
  }
  try {
    const {history} = await local.get({history: []});
    data.history = [data.lastAttempt, ...history].slice(0, 100);
    await local.set(data); return {outcome}; }
  catch (e) { console.error('Status save failed', e); return {outcome, saveFailed: true}; }
}
function clean(source, expected) {
  if (active) return Promise.resolve({outcome:'busy'});
  const task = (async () => {
    let site;
    if (source === 'site') {
      try { site = await getActiveSite(); } catch (_) { return {outcome:'site_unavailable'}; }
      if (!same(site, expected)) return {outcome:'site_changed'};
    }
    try {
      const s = await settings();
      if (source === 'auto' && (!s.enabled || s.pauseUntil > Date.now())) return {outcome:'paused'};
      if (site && s.exclusions.includes(site.origin)) return {outcome:'excluded'};
      const options = {since: s.rangeHours ? Date.now() - s.rangeHours * 3600000 : 0};
      if (site) options.origins = [site.origin];
      else if (s.exclusions.length) options.excludeOrigins = s.exclusions;
      await chrome.browsingData.remove(options, {cache:true});
    } catch (e) {
      console.error('Cache cleanup failed', e);
      return record(source,'error');
    }
    if (source === 'site') {
      try {
        if (!same(await getActiveSite(),site)) return record(source,'reload_skipped');
        await chrome.tabs.reload(site.tabId,{bypassCache:true});
      } catch (e) { return record(source,'reload_failed'); }
    }
    return record(source,'success');
  })();
  active = task;
  return task.finally(() => { if (active === task) active = null; });
}
async function migrate() {
  const d = await local.get(['lastRunAt','lastRunResult','lastSuccessfulCleanupAt','lastFullCleanupAt']);
  const prior = d.lastRunResult === 'success' ? d.lastRunAt : null;
  if (Number.isFinite(prior) && prior > 0) {
    const patch = {};
    if (!d.lastSuccessfulCleanupAt) patch.lastSuccessfulCleanupAt = prior;
    // v2.0 recorded only full-cache successes.
    if (!d.lastFullCleanupAt) patch.lastFullCleanupAt = prior;
    if (Object.keys(patch).length) await local.set(patch);
  }
  await local.remove(['lastRunAt','lastRunResult','lastRunSource','lastError','scheduleError','scheduleRetryAt']);
}
chrome.runtime.onInstalled.addListener(async ({reason}) => {
  if (reason === 'update') {try {await migrate();} catch (e) {console.error('Migration failed', e);}}
  await ensureSchedule();
});
chrome.runtime.onStartup.addListener(() => {void ensureSchedule();});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.enabled || changes.intervalHours)) void ensureSchedule();
});
chrome.alarms.onAlarm.addListener(async a => {
  if (a.name !== ALARM) return;
  try {if ((await settings()).enabled) await clean('auto');} catch (e) {console.error(e);}
});
chrome.runtime.onMessage.addListener((m, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !['popup.html','settings.html'].some(page => sender.url === chrome.runtime.getURL(page))) return;
  let task;
  if (m?.type === 'STATUS') task = (async () => {
    const s = await settings();
    const d = await local.get({lastSuccessfulCleanupAt:null,lastFullCleanupAt:null,lastAttempt:null,scheduleFailed:false});
    const a = await chrome.alarms.get(ALARM);
    return {s,...d,busy:!!active,next:s.enabled && a?.periodInMinutes === s.intervalHours*60 ? a.scheduledTime : null};
  })();
  else if (m?.type === 'DETAIL') task = local.get({...DEFAULTS, history: []});
  else if (m?.type === 'OPTIONS') task = (async () => {
    if (![0,1,24,168,672].includes(m.rangeHours) || !Array.isArray(m.exclusions) || m.exclusions.length > 100) return {invalid:true};
    const origins = [];
    for (const value of m.exclusions) {
      try {
        const url = new URL(value);
        if (!['https:','http:'].includes(url.protocol) || url.username || url.password || url.origin !== value) return {invalid:true};
        origins.push(url.origin);
      } catch { return {invalid:true}; }
    }
    await local.set({rangeHours:m.rangeHours, exclusions:[...new Set(origins)]});
    return {ok:true};
  })();
  else if (m?.type === 'PAUSE') task = (async () => {
    if (![0,1,24].includes(m.hours)) return {invalid:true};
    await local.set({pauseUntil:m.hours ? Date.now() + m.hours * 3600000 : 0});
    await chrome.alarms.clear(ALARM);
    return {ok:await ensureSchedule()};
  })();
  else if (m?.type === 'SAVE') task = (async () => {
    await local.set({enabled:m.enabled === true,intervalHours:validHours(m.intervalHours), ...(!m.enabled ? {pauseUntil:0} : {})});
    return {ok:await ensureSchedule()};
  })();
  else if (m?.type === 'RETRY') task = ensureSchedule().then(ok=>({ok}));
  else if (m?.type === 'CLEAN_NOW') task = clean('manual');
  else if (m?.type === 'SITE') task = getActiveSite().then(site=>({site}));
  else if (m?.type === 'CLEAN_SITE') task = clean('site',m.site);
  else return;
  Promise.resolve(task).then(respond, e => {console.error(e);respond({failed:true});});
  return true;
});
void ensureSchedule();
