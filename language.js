'use strict';
let displayLanguage = 'en';
const tr = key => translations[displayLanguage][key] || translations.en[key] || key;

async function startLanguage(titleKey, redraw) {
  const selector = document.getElementById('language');
  const apply = preference => {
    const manual = Object.hasOwn(translations, preference);
    let locale;
    try { locale = new Intl.Locale((chrome.i18n.getUILanguage() || 'en').replaceAll('_', '-')); }
    catch { locale = new Intl.Locale('en'); }
    let browserLanguage = locale.language;
    if (browserLanguage === 'pt') browserLanguage = 'pt-BR';
    if (browserLanguage === 'zh' && locale.maximize().script === 'Hans') browserLanguage = 'zh-CN';
    displayLanguage = manual ? preference : Object.hasOwn(translations, browserLanguage) ? browserLanguage : 'en';
    document.documentElement.lang = displayLanguage;
    document.title = tr(titleKey);
    for (const el of document.querySelectorAll('[data-msg]')) el.textContent = tr(el.dataset.msg);
    if (selector) selector.value = manual ? preference : 'auto';
    redraw();
  };
  let changed = false;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.language) {
      changed = true;
      apply(changes.language.newValue);
    }
  });
  // Render and start the UI even if the browser is still opening local storage.
  apply('auto');
  Promise.resolve().then(() => chrome.storage.local.get({language:'auto'})).then(({language}) => {
    if (!changed && Object.hasOwn(translations, language) && language !== displayLanguage) apply(language);
  }).catch(() => {});
  if (selector) {
    selector.disabled = false;
    selector.onchange = async () => {
      selector.disabled = true;
      try {
        await chrome.storage.local.set({language:selector.value});
      } catch {
        document.getElementById('notice').textContent = tr('saveFailed');
        const saved = await chrome.storage.local.get({language:'auto'}).catch(() => ({}));
        selector.value = saved.language || 'auto';
      } finally {
        selector.disabled = false;
      }
    };
  }
}
