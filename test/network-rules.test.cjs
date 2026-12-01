const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

// Offline fixtures for the subset of DNR conditions used in the bundled block lists.
// Browser integration is separate: these tests check the shipped filter data.
function matches(rule, url, type, initiator = 'news.example', thirdParty = true) {
  if (rule.action.type !== 'block') return false;
  const { resourceTypes, requestDomains, urlFilter } = rule.condition;
  if (!(resourceTypes ? resourceTypes.includes(type) : type !== 'main_frame')) return false;
  const host = new URL(url).hostname;
  if (requestDomains && !requestDomains.some(domain => host === domain || host.endsWith('.' + domain))) return false;
  if (rule.condition.domainType === 'thirdParty' && !thirdParty) return false;
  if (rule.condition.excludedInitiatorDomains?.some(domain => initiator === domain || initiator.endsWith('.' + domain))) return false;
  if (!urlFilter) return true;
  const domainAnchor = urlFilter.startsWith('||');
  const endAnchor = urlFilter.endsWith('|');
  const pattern = urlFilter.slice(domainAnchor ? 2 : 0, endAnchor ? -1 : undefined)
    .replace(/[.*+?${}()|[\]\\]/g, '\\$&').replaceAll('^', '(?:[^a-z0-9_.%-]|$)');
  const input = domainAnchor ? url.slice(url.indexOf('://') + 3) : url;
  return new RegExp((domainAnchor ? '^(?:[a-z0-9-]+\\.)*' : '') + pattern + (endAnchor ? '$' : ''), 'i').test(input);
}

for (const folder of ['.', 'dist', 'dist-firefox', 'dist-safari']) {
  test(folder + ' bundled network block and allow cases', () => {
    const dir = path.join(__dirname, '..', folder);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json')));
    const rules = manifest.declarative_net_request.rule_resources.filter(entry => entry.enabled)
      .flatMap(entry => JSON.parse(fs.readFileSync(path.join(dir, entry.path))));
    for (const [hostPath, type, expected, initiator, thirdParty] of [
      ['grs.hicloud.com/', 'xmlhttprequest', true],
      ['grs.hicloud.com/', 'xmlhttprequest', false, 'cloud.huawei.com'],
      ['grs.hicloud.com/routing', 'xmlhttprequest', false, 'developer.huawei.com'],
      ['grs.hicloud.com/', 'xmlhttprequest', false, 'www.hicloud.com', false],
      ['app.bugsnag.com/api', 'xmlhttprequest', false, 'app.bugsnag.com', false],
      ['events.reddit.com/collect', 'xmlhttprequest', true],
      ['www.reddit.com/comments/thread', 'xmlhttprequest', false],
      ['ads.youtube.com/banner', 'image', true],
      ['video.example/widget/ads.js?v=1', 'script', true],
      ['video.example/widget/ads.json', 'xmlhttprequest', false],
      ['video.example/doc/pagead.js', 'main_frame', false],
      ['content.s3.amazonaws.com/movie', 'media', false],
      ['cdn.doubleclick.net/banner.woff2', 'font', true],
      ['cdn.doubleclick.net/banner.css', 'stylesheet', true],
      ['doubleclick.net/beacon', 'ping', true],
      ['doubleclick.net/live', 'websocket', true],
      ['ad-delivery.net/ad.png', 'image', true],
      ['wheelszounds.com/go?utm_source=player', 'main_frame', true],
      ['waust.at/s.js?v=42', 'script', true],
      ['www.facebook.com/tr?id=42', 'image', true],
      ['www.facebook.com/tr/?id=42', 'ping', true],
      ['www.facebook.com/travel/photo.jpg', 'image', false],
      ['waust.at/s.json', 'script', false],
      ['cdn.doubleclick.net.example.org/player.css', 'stylesheet', false],
      ['video.example/ads/vast?slot=pre', 'xmlhttprequest', true],
      ['video.example/ads/vastly-different', 'xmlhttprequest', false],
      ['video.example/stream/segment.ts', 'media', false],
      ['video.example/fonts/player.woff2', 'font', false],
      ['video.example/fixture', 'main_frame', false],
    ]) {
      const url = (type === 'websocket' ? 'wss://' : 'https://') + hostPath;
      assert.equal(rules.some(rule => matches(rule, url, type, initiator, thirdParty)), expected, type + ' ' + url);
    }
  });
}
