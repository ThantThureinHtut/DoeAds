const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const tick = () => new Promise(setImmediate);
const content = (name) => fs.readFileSync(path.join(root, 'src/content-scripts', name), 'utf8');
const worker = esbuild.buildSync({
  entryPoints: [path.join(root, 'src/background/service-worker.js')],
  bundle: true,
  format: 'iife',
  write: false,
}).outputFiles[0].text;

function eventChannel() {
  const listeners = new Set();
  return {
    addListener: (listener) => listeners.add(listener),
    removeListener: (listener) => listeners.delete(listener),
    emit: (...args) => {
      for (const listener of listeners) listener(...args);
    },
  };
}

function eventTarget() {
  const channels = new Map();
  const channel = (type) => {
    if (!channels.has(type)) channels.set(type, eventChannel());
    return channels.get(type);
  };
  return {
    addEventListener: (type, listener) => channel(type).addListener(listener),
    removeEventListener: (type, listener) => channel(type).removeListener(listener),
    dispatchEvent: (event) => channel(event.type).emit(event),
  };
}

class DOMEvent {
  constructor(type, options) {
    this.type = type;
    Object.assign(this, options);
  }
}

function page({ url = 'https://example.test/page', ancestor, getFrameSite, existingSettings } = {}) {
  const location = new URL(url);
  if (ancestor) location.ancestorOrigins = [ancestor];
  const document = {
    ...eventTarget(),
    baseURI: location.href,
    querySelector: () => null,
  };
  const attrs = new Set();
  document.documentElement = {
    toggleAttribute: (name, enabled) => enabled ? attrs.add(name) : attrs.delete(name),
  };
  const navigator = { userActivation: { isActive: true } };
  const nativeCalls = [];
  let styleReads = 0;
  const window = {
    ...eventTarget(),
    location,
    open: (...args) => {
      nativeCalls.push(args);
      return { opened: true };
    },
  };
  class Form {
    submit() { nativeCalls.push(['form']); }
    getAttribute(attr) { return attr === 'target' ? 'ad-frame' : 'https://rotate.example/offer'; }
  }
  const storageChange = eventChannel();
  const top = ancestor || getFrameSite
    ? { get location() { throw new Error('Cross-origin frame'); } }
    : window;
  const context = vm.createContext({
    window, top, location, document, navigator, URL,
    Event: DOMEvent, CustomEvent: DOMEvent, HTMLFormElement: Form,
    innerWidth: 1000, innerHeight: 800,
    getComputedStyle(element) { styleReads += 1; return element.style; },
    chrome: {
      storage: {
        local: { get: async () => ({ doeAdsSettings: existingSettings }) },
        onChanged: storageChange,
      },
      runtime: { sendMessage: async () => ({ hostname: getFrameSite }) },
    },
  });
  function run(file) {
    vm.runInContext(content(file), context);
  }
  run('main.js');
  return {
    runIsolated: () => run('isolated.js'),
    mode: (detail) => document.dispatchEvent(new DOMEvent('doe-ads:popup-mode', { detail })),
    settings: (newValue) => storageChange.emit({ doeAdsSettings: { newValue } }, 'local'),
    document, window, navigator, nativeCalls, attrs, styleReads: () => styleReads, Form,
  };
}

function click(page, {
  href = 'https://rotate.example/offer', target = '_blank', trusted = true,
  button = 0, base, overlay = false, player = false, download = false,
} = {}) {
  const node = {
    matches: () => !player,
    hasAttribute: (name) => name === 'download' && download,
    getAttribute: (name) => (name === 'target' ? target : href),
    childElementCount: 0,
    textContent: overlay ? '' : 'Read more',
    style: { position: overlay ? 'absolute' : 'static' },
    getBoundingClientRect: () => ({ width: 500, height: 300 }),
  };
  page.document.querySelector = () => base ? { getAttribute: () => base } : null;
  const event = {
    type: button === 1 ? 'auxclick' : 'click',
    button,
    isTrusted: trusted,
    composedPath: () => [node],
    preventDefault() { this.defaultPrevented = true; },
    stopImmediatePropagation() { this.stopped = true; },
  };
  page.window.dispatchEvent(event);
  return Boolean(event.defaultPrevented && event.stopped);
}

test('strict Sagar defaults stop external, same-site and blank programmatic popups', () => {
  const p = page({ url: 'https://www.sagar-tv.cc/p/smooth-fixture.html' });
  for (const target of [undefined, '_blank', 'other-window']) {
    for (const url of [undefined, 'about:blank', '/redirect', 'https://rotating.example/ad']) {
      assert.equal(p.window.open(url, target), null);
    }
  }
  assert.ok(p.window.open('/real-match', '_self'));
  assert.equal(p.nativeCalls.length, 1);
});

test('embedded frame inherits strict mode and waits for saved settings on browsers without ancestorOrigins', async () => {
  const withOrigin = page({ url: 'https://videoplayer.test/embed', ancestor: 'https://www.sagar-tv.cc' });
  assert.equal(withOrigin.window.open('about:blank'), null);

  const withoutOrigin = page({ url: 'https://videoplayer.test/embed', getFrameSite: 'sagar-tv.cc' });
  withoutOrigin.runIsolated();
  await tick();
  assert.equal(withoutOrigin.window.open('about:blank'), null);
  withoutOrigin.settings({ whitelist: ['sagar-tv.cc'] });
  assert.ok(withoutOrigin.window.open('about:blank'));
  assert.equal(withoutOrigin.attrs.has('data-doe-ads-hide'), false);
});

test('standard blocking preserves same-site and common sign-in windows with real activation', () => {
  const p = page();
  for (const url of ['/episode', 'https://accounts.google.com/signin', 'about:blank']) assert.ok(p.window.open(url));
  for (const url of ['https://rotate.example/', 'https://reviled.thirstacock.com/popup', 'javascript:0']) {
    assert.equal(p.window.open(url), null);
  }
  p.navigator.userActivation.isActive = false;
  assert.equal(p.window.open('/episode'), null);
  p.mode('off');
  assert.ok(p.window.open('https://rotate.example/'));
});

test('strict mode handles nested link targets, synthetic clicks, forms, and middle clicks', () => {
  const p = page({ url: 'https://www.sagar-tv.cc/' });
  assert.equal(click(p), true);
  assert.equal(click(p, { trusted: false, href: '/same-site' }), true);
  assert.equal(click(p, { target: null, base: '_blank' }), true);
  assert.equal(click(p, { target: '_self', button: 1 }), true);
  assert.equal(click(p, { href: '/real-match' }), false);
  assert.equal(click(p, { target: '_self' }), false);
  assert.equal(click(p, { player: true }), false);
  assert.equal(click(p, { download: true }), false);
  const form = new p.Form();
  form.submit();
  assert.equal(p.nativeCalls.length, 0);
  const event = {
    type: 'submit', target: form, isTrusted: true,
    preventDefault() { this.prevented = true; },
    stopImmediatePropagation() {},
  };
  p.window.dispatchEvent(event);
  assert.equal(event.prevented, true);
  p.mode('off');
  form.submit();
  assert.equal(p.nativeCalls.length, 1);
});

test('standard blocking catches empty overlay links without measuring player or normal link clicks', () => {
  const p = page();
  assert.equal(click(p, { player: true }), false);
  assert.equal(click(p), false);
  assert.equal(p.styleReads(), 0);
  assert.equal(click(p, { overlay: true }), true);
  assert.equal(click(p, { href: 'https://reviled.thirstacock.com/ad' }), true);
  assert.equal(p.styleReads(), 1);
});

test('CSS hiding and popup choices apply live and cleanly undo blocked curtains when paused', async () => {
  const p = page({
    url: 'https://www.sagar-tv.cc/p/smooth-fixture.html',
    existingSettings: { popupModes: { 'sagar-tv.cc': 'standard' }, categories: { cosmetic: false } },
  });
  p.runIsolated();
  await tick();
  assert.ok(p.window.open('about:blank'));
  assert.equal(p.attrs.has('data-doe-ads-hide'), false);
  assert.equal(p.attrs.has('data-doe-ads-guard'), true);
  const marks = new Set();
  const curtain = {
    matches: () => true, childElementCount: 0, textContent: '',
    style: { position: 'fixed', zIndex: '100001', backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'none' },
    getBoundingClientRect: () => ({ width: 1000, height: 800 }),
    setAttribute: (name) => marks.add(name),
    removeAttribute: (name) => marks.delete(name),
  };
  p.window.dispatchEvent({ type: 'pointerdown', button: 0, isTrusted: true, target: curtain });
  assert.ok(marks.has('data-doe-ads-curtain'));
  p.settings({ paused: true });
  assert.equal(marks.size, 0);
  assert.equal(p.attrs.has('data-doe-ads-guard'), false);
  assert.ok(p.window.open('https://rotate.example/'));
});

function background(opener = 'https://sagar-tv.cc/p/smooth-fixture.html') {
  let saved = {};
  let rules = [];
  let enabled = ['ads', 'trackers', 'popups'];
  let rejectUpdate = false;
  const closed = [];

  const storage = {
    onChanged: eventChannel(),
    local: {
      get: async () => ({ doeAdsSettings: saved }),
      set: async ({ doeAdsSettings }) => {
        saved = doeAdsSettings;
        storage.onChanged.emit({ doeAdsSettings: { newValue: saved } }, 'local');
      },
      remove: async () => {},
    },
  };
  const api = {
    storage,
    action: { setIcon: async () => {}, setTitle: async () => {} },
    runtime: {
      id: 'doe',
      getManifest: () => ({ background: { service_worker: 'worker.js' } }),
      getURL: (suffix) => 'chrome-extension://doe/' + suffix,
      onMessage: eventChannel(),
      onInstalled: eventChannel(),
      onStartup: eventChannel(),
    },
    tabs: {
      onCreated: eventChannel(), onRemoved: eventChannel(), onUpdated: eventChannel(),
      get: async (tabId) => {
        assert.equal(tabId, 1);
        return { url: opener };
      },
      remove: async (tabId) => { closed.push(tabId); },
    },
    webNavigation: {
      onCreatedNavigationTarget: eventChannel(), onBeforeNavigate: eventChannel(),
      onCommitted: eventChannel(), onErrorOccurred: eventChannel(),
    },
    declarativeNetRequest: {
      getDynamicRules: async () => rules,
      updateDynamicRules: async ({ addRules = [], removeRuleIds = [] }) => {
        rules = rules.filter(({ id }) => !removeRuleIds.includes(id)).concat(addRules);
      },
      getEnabledRulesets: async () => enabled,
      updateEnabledRulesets: async ({ enableRulesetIds, disableRulesetIds }) => {
        if (rejectUpdate) throw new Error('Rule update failed');
        enabled = enabled.filter((id) => !disableRulesetIds.includes(id)).concat(enableRulesetIds);
      },
    },
  };
  vm.runInNewContext(worker, { chrome: api, URL, console: { error() {}, warn() {}, info() {} } });
  function message(data, suffix = 'src/popup/popup.html') {
    return new Promise((resolve) => api.runtime.onMessage.emit(data, {
      id: 'doe', url: api.runtime.getURL(suffix),
    }, resolve));
  }
  return {
    api, message, closed, settings: () => saved, rules: () => rules,
    enabled: () => enabled, rejectUpdate: () => { rejectUpdate = true; },
  };
}

test('navigation backstop catches noopener, blank and same-site redirect ad tabs', async () => {
  const { api, closed } = background();
  const { onCreatedNavigationTarget, onCommitted, onErrorOccurred } = api.webNavigation;
  onCreatedNavigationTarget.emit({ tabId: 2, sourceTabId: 1, url: 'https://unknown.example/ad' });
  api.tabs.onCreated.emit({ id: 3, openerTabId: 1 });
  onCommitted.emit({ tabId: 3, frameId: 0, url: 'about:blank' });
  onCreatedNavigationTarget.emit({ tabId: 4, sourceTabId: 1, url: 'https://sagar-tv.cc/go' });
  onCommitted.emit({ tabId: 4, frameId: 0, url: 'https://sagar-tv.cc/go' });
  api.tabs.onCreated.emit({ id: 5, openerTabId: 1 });
  onErrorOccurred.emit({ tabId: 5, frameId: 0, url: 'https://reviled.thirstacock.com/ad' });
  await tick();
  onCommitted.emit({ tabId: 4, frameId: 0, url: 'https://rotating.example/ad', transitionQualifiers: ['client_redirect'] });
  await tick();
  assert.deepEqual(closed.sort(), [2, 3, 4, 5]);
});

test('navigation backstop leaves manual and legitimate same-site tabs open', async () => {
  const { api, closed } = background();
  api.tabs.onCreated.emit({ id: 2 });
  api.webNavigation.onCommitted.emit({ tabId: 2, frameId: 0, url: 'https://unrelated.example/' });
  api.webNavigation.onCreatedNavigationTarget.emit({ tabId: 3, sourceTabId: 1, url: 'https://sagar-tv.cc/fixture' });
  api.webNavigation.onCommitted.emit({ tabId: 3, frameId: 0, url: 'https://sagar-tv.cc/fixture' });
  await tick();
  api.webNavigation.onCommitted.emit({ tabId: 3, frameId: 0, url: 'https://unrelated.example/', transitionType: 'typed' });
  api.webNavigation.onCreatedNavigationTarget.emit({ tabId: 4, sourceTabId: 1, url: 'https://sagar-tv.cc/fixture' });
  api.webNavigation.onCommitted.emit({ tabId: 4, frameId: 0, url: 'https://sagar-tv.cc/fixture' });
  await tick();
  api.webNavigation.onCommitted.emit({ tabId: 4, frameId: 0, url: 'https://unrelated.example/', transitionType: 'link' });
  await tick();
  assert.deepEqual(closed, []);
});

test('standard mode follows a blank opener to a known ad and keeps other new tabs', async () => {
  const { api, closed } = background('https://anix.com.pl/black-clover-episode-170/');
  api.tabs.onCreated.emit({ id: 2, openerTabId: 1 });
  api.webNavigation.onCommitted.emit({ tabId: 2, frameId: 0, url: 'about:blank' });
  api.webNavigation.onBeforeNavigate.emit({ tabId: 2, frameId: 0, url: 'https://reviled.thirstacock.com/ad' });
  api.webNavigation.onCreatedNavigationTarget.emit({ tabId: 3, sourceTabId: 1, url: 'https://example.com/' });
  api.webNavigation.onCommitted.emit({ tabId: 3, frameId: 0, url: 'https://example.com/' });
  await tick();
  assert.deepEqual(closed, [2]);
});

test('site pause creates its own reloadable allow rule and honors the opener whitelist', async () => {
  const bg = background();
  assert.equal((await bg.message({ type: 'addWhitelist', hostname: 'sagar-tv.cc' })).ok, true);
  assert.equal(bg.rules()[0].action.type, 'allowAllRequests');
  assert.equal(bg.rules()[0].condition.urlFilter, '||sagar-tv.cc^');
  bg.api.webNavigation.onCreatedNavigationTarget.emit({ tabId: 2, sourceTabId: 1, url: 'https://rotate.example/' });
  await tick();
  assert.equal(bg.closed.length, 0);
  assert.equal((await bg.message({ type: 'removeWhitelist', hostname: 'sagar-tv.cc' })).ok, true);
  assert.equal(bg.rules().length, 0);
});

test('saved strict override and global pause take effect and failed ruleset updates preserve settings', async () => {
  const bg = background('https://example.test/');
  assert.equal((await bg.message({ type: 'setPopupMode', hostname: 'example.test', mode: 'strict' })).ok, true);
  bg.api.webNavigation.onCreatedNavigationTarget.emit({ tabId: 2, sourceTabId: 1, url: 'https://rotate.example/' });
  await tick();
  assert.deepEqual(bg.closed, [2]);

  assert.equal((await bg.message({ type: 'setPaused', paused: true })).ok, true);
  assert.equal(bg.enabled().length, 0);
  assert.equal(bg.settings().paused, true);
  bg.api.webNavigation.onCreatedNavigationTarget.emit({ tabId: 3, sourceTabId: 1, url: 'https://rotate.example/' });
  await tick();
  assert.deepEqual(bg.closed, [2]);
  bg.rejectUpdate();
  assert.equal((await bg.message({ type: 'setPaused', paused: false })).ok, false);
  assert.equal(bg.settings().paused, true);
  assert.equal((await bg.message({ type: 'setCategory', category: 'unknown', enabled: true })).ok, false);
});

test('a webpage cannot pause filters or add a site exception through runtime messages', async () => {
  const bg = background();
  for (const sender of [
    { id: 'other', url: 'chrome-extension://doe/src/popup/popup.html' },
    { id: 'doe', tab: { id: 1 }, url: 'https://example.test/src/popup/popup.html' },
  ]) {
    for (const action of [{ type: 'setPaused', paused: true }, { type: 'addWhitelist', hostname: 'example.test' }]) {
      const reply = await new Promise(resolve => bg.api.runtime.onMessage.emit(action, sender, resolve));
      assert.equal(reply.ok, false);
    }
  }
  assert.equal(bg.rules().length, 0);
  assert.equal(bg.enabled().length, 3);
});

test('layout compatibility preserves ad slots on first paint and leaves popup blocking active', async () => {
  const p = page({ url: 'https://player.example/', ancestor: 'https://news.example',
    existingSettings: { layoutSites: ['news.example'] } });
  p.runIsolated();
  assert.equal(p.attrs.has('data-doe-ads-hide'), false);
  await tick();
  assert.equal(p.attrs.has('data-doe-ads-hide'), false);
  assert.equal(p.window.open('https://popads.net/offer'), null);
  p.settings({ layoutSites: ['other.example'] });
  assert.equal(p.attrs.has('data-doe-ads-hide'), true);
});

test('saving and removing layout compatibility keeps all network rulesets enabled', async () => {
  const bg = background();
  for (const enabled of [true, false]) {
    const reply = await bg.message({ type: 'setLayoutMode', hostname: 'news.example', enabled });
    assert.equal(reply.ok, true);
    assert.equal(bg.settings().layoutSites.includes('news.example'), enabled);
    assert.deepEqual(bg.enabled(), ['ads', 'trackers', 'popups']);
    assert.equal(bg.rules().length, 0);
  }
});
