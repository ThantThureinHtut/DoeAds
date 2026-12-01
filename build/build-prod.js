#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');
const targets = {
  chromium: { directory: 'dist', javascript: 'chrome119' },
  firefox: { directory: 'dist-firefox', javascript: 'firefox140' },
  safari: { directory: 'dist-safari', javascript: 'safari18.4' },
};
const browser = process.argv[2] || 'all';
if (browser !== 'all' && !Object.hasOwn(targets, browser)) {
  throw new Error('Choose chromium, firefox, safari, or all.');
}

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

function safariRules(rules) {
  const supported = ['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font',
    'xmlhttprequest', 'ping', 'media', 'websocket', 'other'];

  // Safari uses URL filters for these host blocks and has no equivalent query transform.
  return rules.filter((rule) => rule.action.type === 'block').flatMap((rule) => {
    const { requestDomains, ...condition } = rule.condition;
    if (condition.resourceTypes) {
      condition.resourceTypes = condition.resourceTypes.filter((type) => supported.includes(type));
      if (!condition.resourceTypes.length) return [];
    }
    const conditions = condition.urlFilter || !requestDomains
      ? [condition]
      : requestDomains.map((domain) => ({ ...condition, urlFilter: `||${domain}^` }));
    return conditions.map((item) => ({ ...rule, condition: item }));
  }).map((rule, index) => ({ ...rule, id: index + 1 }));
}

function build(platform) {
  const { directory, javascript } = targets[platform];
  const dist = path.join(ROOT, directory);
  const manifest = JSON.parse(read('manifest.json'));
  const background = manifest.background.service_worker;
  let bytes = 0;

  function write(file, data) {
    const output = path.join(dist, file);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, data);
    bytes += Buffer.byteLength(data);
  }

  if (fs.existsSync(dist)) fs.rmSync(dist, { recursive: true });
  if (platform !== 'chromium') {
    delete manifest.minimum_chrome_version;
    manifest.background = { scripts: [background] };
  }
  if (platform === 'firefox') {
    manifest.optional_permissions = ['privacy'];
    manifest.browser_specific_settings = {
      gecko: {
        id: 'doe-ads@yinsan',
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['none'] },
      },
      gecko_android: { strict_min_version: '140.0' },
    };
  }
  if (platform === 'safari') {
    manifest.background.preferred_environment = ['document'];
    delete manifest.optional_permissions;
  }

  for (const entry of manifest.content_scripts) {
    for (const file of entry.js) {
      write(file, esbuild.transformSync(read(file), { minify: true, target: javascript }).code);
    }

    // about:blank and srcdoc still get script coverage where the richer fallback is unavailable.
    if (platform !== 'chromium') entry.match_about_blank = true;
    if (platform === 'safari') delete entry.match_origin_as_fallback;
  }

  for (const entry of [background, 'src/popup/popup.js', 'src/options/options.js']) {
    const result = esbuild.buildSync({
      entryPoints: [path.join(ROOT, entry)],
      bundle: true,
      minify: true,
      format: 'iife',
      target: javascript,
      write: false,
    });
    write(entry, result.outputFiles[0].text);
  }

  for (const css of [
    'src/common/theme.css',
    'src/popup/popup.css',
    'src/options/options.css',
    'src/content-scripts/cosmetic-filter.css',
  ]) {
    write(css, esbuild.transformSync(read(css), { loader: 'css', minify: true }).code);
  }
  for (const html of ['src/popup/popup.html', 'src/options/options.html']) write(html, read(html));
  for (const name of fs.readdirSync(path.join(ROOT, 'src/icons'))) {
    const icon = `src/icons/${name}`;
    write(icon, fs.readFileSync(path.join(ROOT, icon)));
  }
  for (const { path: file } of manifest.declarative_net_request.rule_resources) {
    const rules = JSON.parse(read(file));
    write(file, JSON.stringify(platform === 'safari' ? safariRules(rules) : rules));
  }
  write('manifest.json', JSON.stringify(manifest, null, 2) + '\n');
  console.log(`${platform}: ${directory}/ (${(bytes / 1024).toFixed(1)} KB unpacked)`);
}

execFileSync(process.execPath, [path.join(__dirname, 'generate-filter-lists.js')], { stdio: 'inherit' });
for (const platform of browser === 'all' ? Object.keys(targets) : [browser]) build(platform);
