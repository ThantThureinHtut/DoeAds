const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('each shipped page script starts independently of the old global filter list', () => {
  for (const directory of ['.', 'dist', 'dist-firefox', 'dist-safari']) {
    const manifest = JSON.parse(fs.readFileSync(directory + '/manifest.json'));
    for (const entry of manifest.content_scripts) {
      assert.equal(entry.js.length, 1);
      const script = fs.readFileSync(directory + '/' + entry.js[0], 'utf8');
      assert.doesNotMatch(script, /__doeAdsFilterLists|__DOE_ADS_FILTERS__/);
      assert.ok(script.includes('sagar-tv.cc'));
    }
  }
});

test('WebRTC control requests permission, preserves stronger settings, and releases its override', async () => {
  const { initNetworkPrivacy } = await import('../src/options/network-privacy.js');
  let granted = false;
  let writes = 0;
  let click;
  let state = { value: 'disable_non_proxied_udp', levelOfControl: 'controllable_by_this_extension' };
  const button = { addEventListener: (_, listener) => { click = listener; } };
  const api = {
    runtime: { getManifest: () => ({ optional_permissions: ['privacy'] }) },
    permissions: { contains: async () => granted, request: async () => (granted = true) },
    privacy: { network: { webRTCIPHandlingPolicy: {
      get: async () => state,
      set: async ({ value }) => { writes++; state = { value, levelOfControl: 'controlled_by_this_extension' }; },
      clear: async () => { state = { value: 'default', levelOfControl: 'controllable_by_this_extension' }; },
    } } },
  };
  initNetworkPrivacy(api, { getElementById: id => id === 'networkPrivacyButton' ? button : {} });
  await new Promise(setImmediate);
  await click();
  assert.equal(writes, 0);
  assert.equal(button.disabled, true);
  state.value = 'default';
  initNetworkPrivacy(api, { getElementById: id => id === 'networkPrivacyButton' ? button : {} });
  await new Promise(setImmediate);
  await click();
  assert.equal(state.value, 'default_public_interface_only');
  await click();
  assert.equal(state.levelOfControl, 'controllable_by_this_extension');
});
