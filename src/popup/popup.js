import { CATEGORY_IDS, QUERY_CLEANING_RULE_ID, RULESET_IDS } from '../common/constants.js';
import { getSettings, onSettingsChanged } from '../common/storage.js';
import { initTheme } from '../common/theme.js';
import { hostnameFromUrl, isPlausibleHostname, isSameOrSubdomain, popupModeForHost } from '../common/net-utils.js';

const api = globalThis.browser || globalThis.chrome;
const $ = (id) => document.getElementById(id);
const siteToggle = $('siteToggle');
const strictToggle = $('strictToggle');
const globalToggle = $('globalToggle');
const error = $('error');
let settings;
let tab;
let host;
let exception;
let busy = false;

function render() {
  exception = settings.whitelist.find((domain) => isSameOrSubdomain(host, domain));
  const noFilters = CATEGORY_IDS.every((category) => settings.categories[category] === false);
  const active = !!host && !settings.paused && !exception && !noFilters;
  const status = $('status');
  status.dataset.active = String(active);
  if (!host) status.textContent = 'Protection is unavailable on this page';
  else if (settings.paused) status.textContent = 'Paused on all sites';
  else if (exception) status.textContent = exception === host ? 'Paused on this site' : `Paused by ${exception}`;
  else status.textContent = noFilters ? 'All filters are off' : 'Protection is on';

  siteToggle.setAttribute('aria-checked', String(active));
  siteToggle.disabled = busy || !isPlausibleHostname(host) || settings.paused || noFilters;
  $('strictRow').hidden = !isPlausibleHostname(host);
  strictToggle.checked = popupModeForHost(host, settings.popupModes) === 'strict';
  strictToggle.disabled = busy || !active || settings.categories.popups === false;
  $('layoutRow').hidden = !isPlausibleHostname(host);
  $('layoutToggle').checked = settings.layoutSites?.includes(host) || false;
  $('layoutToggle').disabled = busy || !active || settings.categories.cosmetic === false;
  globalToggle.textContent = settings.paused ? 'Resume on all sites' : 'Pause on all sites';
  globalToggle.disabled = busy;
}

async function change(message, reload) {
  if (busy) return;
  busy = true;
  render();
  try {
    const result = await api.runtime.sendMessage(message);
    if (!result?.ok) throw new Error(result?.error || 'No response from Doe Ads.');
    settings = await getSettings();
    error.hidden = true;
    if (reload && host && Number.isInteger(tab?.id)) $('reloadPrompt').hidden = false;
  } catch (cause) {
    error.textContent = `Could not save the change. ${cause.message}`;
    error.hidden = false;
  } finally {
    busy = false;
    render();
  }
}

siteToggle.addEventListener('click', () => change({
  type: exception ? 'removeWhitelist' : 'addWhitelist',
  hostname: exception || host,
}, true));

strictToggle.addEventListener('change', () => change({
  type: 'setPopupMode', hostname: host, mode: strictToggle.checked ? 'strict' : 'standard',
}, false));

$('layoutToggle').addEventListener('change', () => change({
  type: 'setLayoutMode', hostname: host, enabled: $('layoutToggle').checked,
}, true));

globalToggle.addEventListener('click', () => change({
  type: 'setPaused', paused: !settings.paused,
}, true));

$('reload').addEventListener('click', async () => {
  try {
    await api.tabs.reload(tab.id);
    window.close();
  } catch (cause) {
    error.textContent = `Could not reload the page. ${cause.message}`;
    error.hidden = false;
  }
});

$('options').addEventListener('click', () => api.runtime.openOptionsPage());

async function showCount() {
  if (!host || !Number.isInteger(tab?.id)) return;
  try {
    const { rulesMatchedInfo } = await api.declarativeNetRequest.getMatchedRules({ tabId: tab.id });
    const staticRulesets = Object.values(RULESET_IDS);
    const count = rulesMatchedInfo.filter(({ rule }) =>
      staticRulesets.includes(rule.rulesetId) && rule.ruleId !== QUERY_CLEANING_RULE_ID).length;
    $('countNumber').textContent = count.toLocaleString();
    $('countLabel').textContent = count === 1 ? 'request blocked in this tab' : 'requests blocked in this tab';
    $('count').hidden = false;
  } catch {
    // Some browsers do not expose matched requests to the extension.
  }
}

async function init() {
  const [currentSettings, tabs] = await Promise.all([
    getSettings(),
    api.tabs.query({ active: true, currentWindow: true }),
  ]);
  settings = currentSettings;
  [tab] = tabs;
  host = /^https?:/.test(tab?.url || '') ? hostnameFromUrl(tab.url) : null;
  $('site').textContent = host || 'Current page';
  render();
  onSettingsChanged((updated) => {
    if (!updated) return;
    settings = updated;
    render();
  });
  void showCount();
}

void initTheme();
init().catch(() => {
  $('status').textContent = 'Could not load protection status';
});
