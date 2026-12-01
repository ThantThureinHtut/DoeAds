import { initConnectionControls } from "./connection-controls.mjs";
import { initNetworkPrivacy } from './network-privacy.js';
import { getSettings, onSettingsChanged } from '../common/storage.js';
import { isPlausibleHostname } from '../common/net-utils.js';

const chrome = globalThis.browser || globalThis.chrome;

const powerBtn = document.getElementById('powerBtn');
const powerBtnText = document.getElementById('powerBtnText');
const catAds = document.getElementById('cat-ads');
const catTrackers = document.getElementById('cat-trackers');
const catPopups = document.getElementById('cat-popups');
const catCosmetic = document.getElementById('cat-cosmetic');
const whitelistInput = document.getElementById('whitelistInput');
const addWhitelistBtn = document.getElementById('addWhitelistBtn');
const whitelistList = document.getElementById('whitelistList');
const whitelistEmpty = document.getElementById('whitelistEmpty');
const exportWhitelistBtn = document.getElementById('exportWhitelistBtn');
const resetBtn = document.getElementById('resetBtn');
const versionLabel = document.getElementById('versionLabel');

const actionError = document.getElementById('actionError');

/**
 * Sends an action to the service worker and surfaces failures.
 *
 * The worker used to let a rejected promise escape its message handler, which meant sendResponse
 * was never called and the UI simply carried on as if the action had worked — the "Rule with id N
 * does not have a unique ID" failure was invisible here. Every action now reports its outcome.
 */
async function sendAction(message) {
  try {
    const response = await chrome.runtime.sendMessage(message);
    if (response && response.ok) {
      actionError.hidden = true;
      return true;
    }
    actionError.textContent = `Could not complete that action: ${(response && response.error) || 'no response'}`;
  } catch (err) {
    actionError.textContent = `Could not reach the extension background: ${(err && err.message) || err}`;
  }
  actionError.hidden = false;
  return false;
}

const categoryCheckboxes = { ads: catAds, trackers: catTrackers, popups: catPopups, cosmetic: catCosmetic };

function renderWhitelist(whitelist) {
  whitelistList.textContent = '';
  whitelistEmpty.style.display = whitelist.length === 0 ? 'block' : 'none';

  for (const hostname of whitelist) {
    const item = document.createElement('li');
    item.className = 'whitelist-item';

    const label = document.createElement('span');
    label.textContent = hostname;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'whitelist-remove';
    removeBtn.textContent = 'Remove';
    removeBtn.addEventListener('click', () => {
      sendAction({ type: 'removeWhitelist', hostname });
    });

    item.appendChild(label);
    item.appendChild(removeBtn);
    whitelistList.appendChild(item);
  }
}

function render(settings) {
  powerBtn.classList.toggle('is-paused', settings.paused);
  powerBtn.dataset.paused = String(settings.paused);
  powerBtnText.textContent = settings.paused ? 'Resume on all sites' : 'Pause on all sites';

  for (const [category, checkbox] of Object.entries(categoryCheckboxes)) {
    checkbox.checked = settings.categories[category] !== false;
  }

  renderWhitelist(settings.whitelist);
}

async function init() {
  versionLabel.textContent = `Doe Ads v${chrome.runtime.getManifest().version}`;
  const settings = await getSettings();
  render(settings);
  onSettingsChanged((newSettings) => {
    if (newSettings) render(newSettings);
  });
}

powerBtn.addEventListener('click', () => {
  const isCurrentlyPaused = powerBtn.dataset.paused === 'true';
  sendAction({ type: 'setPaused', paused: !isCurrentlyPaused });
});

for (const [category, checkbox] of Object.entries(categoryCheckboxes)) {
  checkbox.addEventListener('change', async () => {
    const saved = await sendAction({ type: 'setCategory', category, enabled: checkbox.checked });
    if (!saved) render(await getSettings());
  });
}

async function submitWhitelistInput() {
  const value = whitelistInput.value.trim().toLowerCase();
  if (!isPlausibleHostname(value)) {
    whitelistInput.setCustomValidity('Enter a valid domain, e.g. example.com');
    whitelistInput.reportValidity();
    return;
  }
  whitelistInput.setCustomValidity('');
  if (await sendAction({ type: 'addWhitelist', hostname: value })) whitelistInput.value = '';
}

addWhitelistBtn.addEventListener('click', submitWhitelistInput);
whitelistInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') submitWhitelistInput();
});
whitelistInput.addEventListener('input', () => whitelistInput.setCustomValidity(''));

exportWhitelistBtn.addEventListener('click', async () => {
  const settings = await getSettings();
  const blob = new Blob([JSON.stringify({ whitelist: settings.whitelist }, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'doe-ads-whitelist.json';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
});

resetBtn.addEventListener('click', () => {
  if (confirm('Reset all Doe Ads settings, including paused sites and strict popup settings?')) {
    sendAction({ type: 'resetSettings' });
  }
});

init();

initNetworkPrivacy(chrome, document);
initConnectionControls(chrome, document);
