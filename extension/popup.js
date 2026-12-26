import { bypassRules, InterfaceError } from './rules.js';

const element = id => document.getElementById(id);
const key = element('key');
const bypass = element('bypass');
const status = element('status');
const connect = element('connect');
const disconnect = element('disconnect');
const save = element('save');
const message = element('message');
const picker = element('language');
const runtime = globalThis.chrome?.runtime;
let busy = false;
let language = 'en';
let catalogs;
let state = { active: false, enabled: false, keySaved: false };
let notice;

function translate(code, line) {
  const text = catalogs[language][code]?.message ?? catalogs[language].error.message;
  return line === undefined ? text : text.replace('{line}', new Intl.NumberFormat(language, { useGrouping: false }).format(line));
}

function show(code = '', error = false, line) {
  notice = { code, error, line };
  message.textContent = code ? translate(code, line) : '';
  message.hidden = !code;
  message.dataset.error = String(error);
}

function render() {
  status.dataset.state = state.active ? 'active' : state.enabled ? 'interrupted' : 'off';
  status.textContent = translate(state.active ? 'statusActive' : state.enabled ? 'statusInterrupted' : 'statusOff');
  disconnect.hidden = !state.enabled;
  connect.textContent = translate(state.enabled ? 'reconnect' : 'connect');
  element('key-hint').textContent = translate(state.keySaved ? 'keySaved' : 'keyHint');
}

function selectLanguage(value) {
  language = value === 'fa' ? 'fa' : 'en';
  document.documentElement.lang = language;
  document.documentElement.dir = language === 'fa' ? 'rtl' : 'ltr';
  document.title = translate('productName');
  picker.value = language;
  for (const elem of document.querySelectorAll('[data-text]')) elem.textContent = translate(elem.dataset.text);
  for (const elem of document.querySelectorAll('[data-aria]')) elem.setAttribute('aria-label', translate(elem.dataset.aria));
  render();
  if (notice) show(notice.code, notice.error, notice.line);
}

async function run(action) {
  if (busy) return;
  busy = true;
  for (const control of [connect, disconnect, save, bypass, key]) control.disabled = true;
  show();
  try {
    if (action === 'save' || action === 'connect') bypassRules(bypass.value);
    if (!runtime?.id) throw new InterfaceError('preview');
    const result = await runtime.sendMessage({ action, key: action === 'connect' ? key.value : '', bypass: bypass.value });
    if (result.error) throw new InterfaceError(result.error, result.line);
    state = result.state;
    render();
    if (action === 'status') bypass.value = state.bypass;
    if (action === 'connect') key.value = '';
    if (action === 'save') show('saved');
  } catch (error) {
    show(error instanceof InterfaceError ? error.code : 'error', true, error.line);
  } finally {
    for (const control of [connect, disconnect, save, bypass, key]) control.disabled = false;
    busy = false;
  }
}

const [english, persian] = await Promise.all(['en', 'fa'].map(locale =>
  fetch(`_locales/${locale}/messages.json`).then(response => response.json())
));
catalogs = { en: english, fa: persian };
const preferred = globalThis.chrome?.i18n?.getUILanguage() ?? navigator.language;
const defaultLanguage = preferred.split('-')[0] === 'fa' ? 'fa' : 'en';
const storage = globalThis.chrome?.storage?.local;
const preference = await storage?.get({ uiLanguage: defaultLanguage });
selectLanguage(preference?.uiLanguage ?? defaultLanguage);

picker.addEventListener('change', () => {
  selectLanguage(picker.value);
  storage?.set({ uiLanguage: language }).catch(() => show('error', true));
});
connect.addEventListener('click', () => run('connect'));
disconnect.addEventListener('click', () => run('disconnect'));
save.addEventListener('click', () => run('save'));
key.addEventListener('keydown', event => { if (event.key === 'Enter') run('connect'); });
if (runtime?.id) run('status');
