import { bypassRules, InterfaceError } from './rules.js';

const proxy = chrome.proxy.settings;
const webRTC = chrome.privacy.network.webRTCIPHandlingPolicy;
const prediction = chrome.privacy.network.networkPredictionEnabled;
const scope = 'regular';
const hostName = 'local.outline_chrome';
const stateDefaults = { enabled: false, key: '', bypass: '' };
let native;
let nativePort;
let queue = Promise.resolve();

chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

function enqueue(work) {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
}

function stopNative() {
  native?.disconnect();
  native = undefined;
  nativePort = undefined;
}

function startNative(key) {
  const errors = {
    key: 'unsupportedKey',
    download: 'downloadFailed',
    listen: 'listenFailed'
  };
  return new Promise((resolve, reject) => {
    const connection = chrome.runtime.connectNative(hostName);
    const timer = setTimeout(() => {
      reject(new InterfaceError('timeout'));
      connection.disconnect();
    }, 17000);
    connection.onDisconnect.addListener(() => {
      const missing = chrome.runtime.lastError?.message.includes('not found');
      clearTimeout(timer);
      if (native === connection) {
        native = undefined;
        nativePort = undefined;
        chrome.action.setBadgeText({ text: '!' });
      }
      reject(new InterfaceError(missing ? 'missingHost' : 'hostDisconnected'));
    });
    connection.onMessage.addListener(response => {
      clearTimeout(timer);
      if (!Number.isInteger(response.port) || response.port < 1 || response.port > 65535) {
        reject(new InterfaceError(errors[response.error] ?? 'invalidResponse'));
        connection.disconnect();
        return;
      }
      resolve({ connection, port: response.port });
    });
    connection.postMessage({ key });
  });
}

async function installProxy(port, rules) {
  const value = {
    mode: 'fixed_servers',
    rules: { singleProxy: { scheme: 'socks5', host: '127.0.0.1', port }, bypassList: rules }
  };
  await proxy.set({ scope, value });
  if ((await proxy.get({})).levelOfControl !== 'controlled_by_this_extension') {
    throw new InterfaceError('proxyControlled');
  }
}

async function setPrivacy() {
  await webRTC.set({ scope, value: 'disable_non_proxied_udp' });
  await prediction.set({ scope, value: false });
  const setting = await webRTC.get({});
  if (setting.value !== 'disable_non_proxied_udp') throw new InterfaceError('privacyFailed');
}

async function connect(state, previous) {
  const rules = bypassRules(state.bypass);
  const level = (await proxy.get({})).levelOfControl;
  if (level !== 'controllable_by_this_extension' && level !== 'controlled_by_this_extension') {
    throw new InterfaceError('proxyControlled');
  }
  const replacement = await startNative(state.key);
  try {
    await setPrivacy();
    await installProxy(replacement.port, rules);
    await chrome.storage.local.set(state);
  } catch (error) {
    replacement.connection.disconnect();
    if (previous.enabled && nativePort) {
      await installProxy(nativePort, bypassRules(previous.bypass));
    } else if (!previous.enabled) {
      await Promise.allSettled([proxy.clear({ scope }), webRTC.clear({ scope }), prediction.clear({ scope })]);
    }
    throw error;
  }
  stopNative();
  native = replacement.connection;
  nativePort = replacement.port;
  await chrome.action.setBadgeText({ text: 'ON' });
}

async function status() {
  const { enabled, key, bypass } = await chrome.storage.local.get(stateDefaults);
  const setting = await proxy.get({});
  const active = Boolean(nativePort && setting.levelOfControl === 'controlled_by_this_extension'
    && setting.value.rules?.singleProxy?.port === nativePort);
  return { enabled, active, keySaved: Boolean(key), bypass };
}

async function handle(message) {
  const previous = await chrome.storage.local.get(stateDefaults);
  switch (message?.action) {
    case 'status':
      break;
    case 'connect': {
      const key = message.key.trim() || previous.key;
      if (!/^(?:ss|ssconf|https):\/\//i.test(key) || key.length > 16384) throw new InterfaceError('invalidKey');
      await connect({ key, bypass: message.bypass, enabled: true }, previous);
      break;
    }
    case 'save': {
      const rules = bypassRules(message.bypass);
      if (previous.enabled) {
        if (!nativePort) throw new InterfaceError('reconnectToSave');
        await installProxy(nativePort, rules);
      }
      await chrome.storage.local.set({ bypass: message.bypass });
      break;
    }
    case 'disconnect':
      await chrome.storage.local.set({ enabled: false });
      await Promise.all([proxy.clear({ scope }), webRTC.clear({ scope }), prediction.clear({ scope })]);
      stopNative();
      await chrome.action.setBadgeText({ text: '' });
      break;
    default:
      throw new InterfaceError('invalidRequest');
  }
  return status();
}

function restore() {
  enqueue(async () => {
    const state = await chrome.storage.local.get(stateDefaults);
    if (state.enabled && !nativePort) await connect(state, state);
  }).catch(() => chrome.action.setBadgeText({ text: '!' }));
}

chrome.runtime.onStartup.addListener(restore);
chrome.runtime.onInstalled.addListener(restore);
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  enqueue(() => handle(message)).then(
    state => sendResponse({ state }),
    error => sendResponse({ error: error instanceof InterfaceError ? error.code : 'error', line: error.line })
  );
  return true;
});
