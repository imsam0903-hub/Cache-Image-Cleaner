'use strict';
const ALARM = 'scheduled-cache-cleanup';
const HOURS = [1, 3, 6, 12, 24, 168];
const DEFAULTS = {enabled: false, intervalHours: 24, pauseUntil: 0, rangeHours: 0, exclusions: []};
const local = chrome.storage.local;
const validHours = n => HOURS.includes(n) ? n : 24;
let scheduleTail = Promise.resolve();
let active = null;
let badgeTimer = null;
const getAlarm = async () => (await chrome.alarms.getAll()).find(a => a.name === ALARM);
const rangeValues = [0,1,24,168,672];

async function setBadge(text, color) {
  try {
    if (!chrome.action?.setBadgeText) return;
    await chrome.action.setBadgeText({text});
    if (text && color && chrome.action.setBadgeBackgroundColor) {
      await chrome.action.setBadgeBackgroundColor({color});
    }
  } catch {}
}

async function syncBadge(s) {
  try {
    const cur = s || await settings();
    if (cur.enabled && cur.pauseUntil > Date.now()) await setBadge('II', '#d97706');
    else await setBadge('', '');
  } catch {}
}

function flashBadge(text, color) {
  if (badgeTimer) clearTimeout(badgeTimer);
  void setBadge(text, color);
  badgeTimer = setTimeout(() => { badgeTimer = null; void syncBadge(); }, 2500);
}

async function settings() {
  const s = await local.get(DEFAULTS);
  return {...s, enabled: s.enabled === true, intervalHours: validHours(Number(s.intervalHours)),
    pauseUntil: Number.isFinite(s.pauseUntil) ? s.pauseUntil : 0,
    exclusions: Array.isArray(s.exclusions) ? s.exclusions : []};
}
function ensureSchedule() {
  const run = scheduleTail.catch(() => {}).then(async () => {
    try {
      const s = await settings();
      const a = await getAlarm();
      const minutes = s.intervalHours * 60;
      const paused = s.pauseUntil > Date.now();
      if (!s.enabled) {
        if (a) await chrome.alarms.clear(ALARM);
      } else if (!a || a.periodInMinutes !== minutes || (paused && Math.abs(a.scheduledTime - s.pauseUntil) > 1000)) {
        await chrome.alarms.create(ALARM, {when: paused ? s.pauseUntil : Date.now() + minutes * 60000, periodInMinutes: minutes});
        // Chrome 111 supports promise creation; verify the actual registration.
        const next = await getAlarm();
        if (!next || next.periodInMinutes !== minutes) throw new Error('alarm not registered');
      }
      if ((await local.get({scheduleFailed:false})).scheduleFailed) await local.set({scheduleFailed: false});
      if (!badgeTimer) await syncBadge(s);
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
  const ok = ['success','reload_failed','reload_skipped'].includes(outcome);
  if (ok) {
    data.lastSuccessfulCleanupAt = at;
    if (source !== 'site') data.lastFullCleanupAt = at;
    flashBadge('✓', '#16a34a');
  } else if (outcome === 'error') {
    flashBadge('!', '#dc2626');
  }
  try {
    const {history} = await local.get({history: []});
    data.history = [data.lastAttempt, ...(Array.isArray(history) ? history : [])].slice(0, 100);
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
      const raw = await local.get(DEFAULTS);
      if (!rangeValues.includes(raw.rangeHours) || !Array.isArray(raw.exclusions) || raw.exclusions.some(v => {try {const u = new URL(v); return !['http:', 'https:'].includes(u.protocol) || u.origin !== v;} catch {return true;}})) throw new Error('Invalid cleanup settings; save settings again');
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
  if (area === 'local' && (changes.enabled || changes.intervalHours || changes.pauseUntil)) void ensureSchedule();
});
chrome.alarms.onAlarm.addListener(async a => {
  if (a.name !== ALARM) return;
  try {if ((await settings()).enabled) await clean('auto');} catch (e) {console.error(e);}
});
chrome.commands?.onCommand?.addListener(async command => {
  if (command === 'clean-now') {
    try { await clean('manual'); } catch (e) { console.error(e); }
  }
});
chrome.runtime.onMessage.addListener((m, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  const base = chrome.runtime.getURL('');
  // Internal pages only; Chrome may omit sender.url for an extension context.
  let trusted = false;
  if (sender.url) {
    try { const u = new URL(sender.url); trusted = ['popup.html','settings.html'].some(page => u.protocol + '//' + u.host + u.pathname === base + page); } catch {}
  } else trusted = sender.origin === base.slice(0,-1) || (!sender.origin && !sender.tab);
  if (!trusted) { console.warn('Rejected internal request', m?.type); respond({failed:true,code:'UNTRUSTED_SENDER'}); return; }
  let task;
  if (m?.type === 'STATUS') task = (async () => {
    const s = await settings();
    const d = await local.get({lastSuccessfulCleanupAt:null,lastFullCleanupAt:null,lastAttempt:null,scheduleFailed:false});
    let a, scheduleFailed = d.scheduleFailed;
    try {
      a = await getAlarm();
      if (s.enabled && (!a || a.periodInMinutes !== s.intervalHours*60)) {
        // Reconcile missing alarms without blocking status if the alarm API fails.
        if (await ensureSchedule()) { a = await getAlarm(); scheduleFailed = false; }
        else scheduleFailed = true;
      }
    } catch (e) { console.warn('Status alarm lookup failed', e); scheduleFailed = true; }
    return {s,...d,scheduleFailed,busy:!!active,next:s.enabled && a?.periodInMinutes === s.intervalHours*60 ? a.scheduledTime : null};
  })();
  else if (m?.type === 'DETAIL') task = (async () => { const s = await settings(); const {history} = await local.get({history:[]}); return {...s,history:Array.isArray(history)?history.filter(row=>row && Number.isFinite(row.at)):[]}; })();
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
  else if (m?.type === 'TOGGLE_EXCLUDE') task = (async () => {
    let origin;
    try {
      const url = new URL(m.origin);
      if (!['https:','http:'].includes(url.protocol) || url.username || url.password || url.origin !== m.origin) return {invalid:true};
      origin = url.origin;
    } catch { return {invalid:true}; }
    const s = await settings();
    const set = new Set(s.exclusions);
    let excluded;
    if (set.has(origin)) { set.delete(origin); excluded = false; }
    else {
      if (set.size >= 100) return {full:true};
      set.add(origin); excluded = true;
    }
    await local.set({exclusions:[...set]});
    return {ok:true, excluded};
  })();
  else if (m?.type === 'CLEAR_HISTORY') task = (async () => {
    await local.set({history:[]});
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
  else if (m?.type === 'SITE') task = (async () => {
    const [site, s] = await Promise.all([getActiveSite(), settings()]);
    return {site, excluded: !!(site && s.exclusions.includes(site.origin))};
  })();
  else if (m?.type === 'CLEAN_SITE') task = clean('site',m.site);
  else { respond({failed:true,code:'UNKNOWN_REQUEST'}); return; }
  Promise.resolve(task).then(respond, e => {console.error('Request failed',m?.type,e);respond({failed:true,code:'WORKER_'+m?.type});});
  return true;
});
void ensureSchedule();
