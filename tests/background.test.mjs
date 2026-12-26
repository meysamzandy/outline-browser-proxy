import assert from 'node:assert/strict';
import test from 'node:test';

function event() {
  const listeners = new Set();
  return {
    addListener: fn => listeners.add(fn),
    emit: (...args) => { for (const fn of listeners) fn(...args); }
  };
}

function setting(original) {
  let value;
  return {
    get: async () => ({ value: value ?? original, levelOfControl: value === undefined
      ? 'controllable_by_this_extension' : 'controlled_by_this_extension' }),
    set: async options => { value = options.value; },
    clear: async () => { value = undefined; }
  };
}

test('connection uses a browser proxy, updates bypass and restores previous settings', async () => {
  const storage = {};
  const proxy = setting({ mode: 'system' });
  const rtc = setting('default');
  const prediction = setting(true);
  const messages = event();
  const onStartup = event();
  let current;
  let port = 43210;
  globalThis.chrome = {
    storage: { local: { get: async defaults => ({ ...defaults, ...storage }), set: async values => Object.assign(storage, values), setAccessLevel() {} } },
    proxy: { settings: proxy },
    privacy: { network: { webRTCIPHandlingPolicy: rtc, networkPredictionEnabled: prediction } },
    action: { setBadgeText() {} },
    runtime: {
      onMessage: messages,
      onStartup,
      onInstalled: event(),
      connectNative() {
        const connection = { onDisconnect: event(), onMessage: event() };
        connection.disconnect = () => connection.onDisconnect.emit();
        connection.postMessage = () => queueMicrotask(() => connection.onMessage.emit({ port: port++ }));
        current = connection;
        return connection;
      }
    }
  };
  await import('../extension/background.js');
  const request = (action, other = {}) => new Promise(resolve => messages.emit({ action, ...other }, {}, resolve));
  const connected = await request('connect', { key: 'ss://test', bypass: '*.example.ir' });
  assert.equal(connected.state.active, true);
  assert.equal(connected.state.keySaved, true);
  assert.equal(Object.hasOwn(connected.state, 'key'), false);
  assert.deepEqual((await proxy.get()).value, {
    mode: 'fixed_servers',
    rules: { singleProxy: { scheme: 'socks5', host: '127.0.0.1', port: 43210 }, bypassList: ['*.example.ir', '*.example.ir.'] }
  });
  assert.equal((await rtc.get()).value, 'disable_non_proxied_udp');
  assert.equal((await prediction.get()).value, false);
  await request('save', { bypass: '192.168.10.0/24' });
  assert.deepEqual((await proxy.get()).value.rules.bypassList, ['192.168.10.0/24']);
  const bad = await request('save', { bypass: 'https://example.ir/account' });
  assert.ok(bad.error);
  assert.deepEqual((await proxy.get()).value.rules.bypassList, ['192.168.10.0/24']);
  current.disconnect();
  const interrupted = await request('status');
  assert.equal(interrupted.state.enabled, true);
  assert.equal(interrupted.state.active, false);
  assert.equal((await proxy.get()).value.mode, 'fixed_servers');
  onStartup.emit();
  const restored = await request('status');
  assert.equal(restored.state.active, true);
  assert.equal((await proxy.get()).value.rules.singleProxy.port, 43211);
  await request('disconnect');
  assert.equal((await proxy.get()).value.mode, 'system');
  assert.equal((await rtc.get()).value, 'default');
  assert.equal((await prediction.get()).value, true);
});
