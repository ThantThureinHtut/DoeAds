// Doe Ads — background service worker.
//
// This is the single writer of chrome.storage.local settings and the single caller of
// chrome.declarativeNetRequest mutation APIs. The popup and options pages only ever read
// settings and send action messages here — that avoids a lost-update race if both UI
// surfaces are open and mutate settings at the same moment.

import {
  STORAGE_KEY,
  CATEGORY_IDS,
  cloneDefaultSettings,
  RULESET_IDS,
  WHITELIST_RULE_ID_START,
  WHITELIST_RULE_PRIORITY,
  POPUP_TAB_WINDOW_MS,
} from '../common/constants.js';
import { getSettings, setSettings } from '../common/storage.js';
import {
  hostnameFromUrl, matchesAnyDomain, isPlausibleHostname, isSameOrSubdomain, popupModeForHost,
} from '../common/net-utils.js';
import { popupDomains } from '../common/popup-domains.mjs';

const chrome = globalThis.browser || globalThis.chrome;
const safari = chrome.runtime.getManifest().background?.preferred_environment?.includes('document');

// Serializes settings mutations so concurrent messages (e.g. popup + options both open)
// can't interleave read-modify-write cycles against chrome.storage.local.
let mutationQueue = Promise.resolve();
function withLock(fn) {
  const next = mutationQueue.then(fn, fn);
  mutationQueue = next.catch(() => {});
  return next;
}

// ---------------------------------------------------------------------------------------
// Ruleset reconciliation (pause/resume + category toggles)
// ---------------------------------------------------------------------------------------

async function applyRulesetState(settings) {
  const s = settings || (await getSettings());
  const desiredEnabled = s.paused
    ? []
    : Object.values(RULESET_IDS).filter((rulesetId) => s.categories[rulesetId] !== false);

  const current = await chrome.declarativeNetRequest.getEnabledRulesets();
  const enableRulesetIds = desiredEnabled.filter((id) => !current.includes(id));
  const disableRulesetIds = current.filter((id) => !desiredEnabled.includes(id));

  if (enableRulesetIds.length || disableRulesetIds.length) {
    await chrome.declarativeNetRequest.updateEnabledRulesets({ enableRulesetIds, disableRulesetIds });
  }

  await updateActionUi(s);
}

async function updateActionUi(settings) {
  const paused = settings.paused;
  const suffix = paused ? '-paused' : '';

  // Paths must be root-absolute: chrome.action.setIcon resolves a relative path against the
  // *calling context's* URL, and this service worker lives at /src/background/, so a bare
  // "src/icons/..." would resolve to /src/background/src/icons/... and fail to fetch.
  // Isolated in its own try/catch so an icon problem can never abort ruleset reconciliation.
  try {
    await chrome.action.setIcon({
      path: {
        16: `/src/icons/icon16${suffix}.png`,
        32: `/src/icons/icon32${suffix}.png`,
        48: `/src/icons/icon48${suffix}.png`,
        128: `/src/icons/icon128${suffix}.png`,
      },
    });
  } catch (err) {
    console.warn('Doe Ads: could not update toolbar icon', err);
  }

  try {
    await chrome.action.setTitle({
      title: paused ? 'Doe Ads — Paused' : 'Doe Ads — Protecting this browser',
    });
  } catch {
    // The toolbar title is optional on browsers that cannot display it.
  }
}

// ---------------------------------------------------------------------------------------
// Per-site whitelist <-> dynamic DNR "allow" rules
// ---------------------------------------------------------------------------------------

/**
 * Builds the dynamic rule that backs one whitelisted hostname.
 *
 * `allowAllRequests` — not a plain `allow` — is what "pause on this site" actually means: it
 * exempts a document and everything beneath it in the frame hierarchy. The previous form,
 * `action: {type:'allow'}` with `condition: {requestDomains:[hostname]}`, matched on the domain
 * being *requested* rather than the page the request came from, so it permitted requests TO the
 * site (which were never blocked anyway) while the third-party ads ON its pages stayed blocked.
 * The feature never did what its label said.
 */
function whitelistRule(hostname, ruleId) {
  return {
    id: ruleId,
    priority: WHITELIST_RULE_PRIORITY,
    action: { type: 'allowAllRequests' },
    condition: {
      urlFilter: `||${hostname}^`,
      resourceTypes: safari ? ['main_frame'] : ['main_frame', 'sub_frame'],
    },
  };
}

function isWhitelistRuleId(id) {
  return typeof id === 'number' && id >= WHITELIST_RULE_ID_START;
}

async function getWhitelistRules() {
  const all = await chrome.declarativeNetRequest.getDynamicRules();
  return all.filter((rule) => isWhitelistRuleId(rule.id));
}

/**
 * Reconciles the dynamic "allow" rules against the whitelist the user actually configured.
 *
 * Necessary because a rule write and a settings write are two separate persisted operations and
 * an MV3 service worker can be killed between them. The dangerous direction is a dynamic rule
 * with no corresponding settings entry: an orphaned allow rule at priority 1000 outranks every
 * static block rule, so protection is silently off for that domain while the Options page shows
 * an empty whitelist and the popup still reports "Active".
 *
 * Settings are the statement of intent; the rule table is what gets repaired to match. This also
 * migrates rules written in the old `allow`/`requestDomains` form to `allowAllRequests` (see
 * whitelistRule above) the first time it runs after an upgrade.
 *
 * Writes nothing when everything already agrees, so it is cheap to call on every worker wake-up.
 */
async function reconcileWhitelistRules() {
  return withLock(async () => {
    const settings = await getSettings();
    const existing = await getWhitelistRules();

    const wanted = settings.whitelist.filter(isPlausibleHostname);
    const byId = new Map(existing.map((rule) => [rule.id, rule]));

    const consistent =
      wanted.length === existing.length &&
      wanted.every((hostname) => {
        const ruleId = settings.whitelistRuleIds[hostname];
        const rule = byId.get(ruleId);
        return (
          rule &&
          rule.action.type === 'allowAllRequests' &&
          rule.condition.urlFilter === `||${hostname}^` &&
          rule.condition.resourceTypes?.includes('sub_frame') === !safari
        );
      });

    if (consistent) return settings;

    // Rebuild from scratch rather than diffing: the set is tiny, and a full rebuild repairs
    // orphans, missing rules, stale ids and the old rule form in a single operation.
    const removeRuleIds = existing.map((rule) => rule.id);
    let nextId = Math.max(
      WHITELIST_RULE_ID_START,
      settings.nextWhitelistRuleId || WHITELIST_RULE_ID_START,
      ...removeRuleIds.map((id) => id + 1)
    );

    const whitelistRuleIds = {};
    const addRules = [];
    for (const hostname of wanted) {
      if (whitelistRuleIds[hostname] !== undefined) continue; // de-duplicate
      const ruleId = nextId;
      nextId += 1;
      whitelistRuleIds[hostname] = ruleId;
      addRules.push(whitelistRule(hostname, ruleId));
    }

    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });

    const repaired = {
      ...settings,
      whitelist: Object.keys(whitelistRuleIds),
      whitelistRuleIds,
      nextWhitelistRuleId: nextId,
    };
    await setSettings(repaired);
    console.info(
      `Doe Ads: repaired whitelist rules (removed ${removeRuleIds.length}, added ${addRules.length})`
    );
    return repaired;
  });
}

async function addWhitelistHostname(hostname) {
  // Re-validate server-side even though options.js already checks this client-side — defense
  // in depth against any future UI-layer bug forwarding unvalidated input into a DNR rule.
  if (!isPlausibleHostname(hostname)) throw new Error('invalid hostname');

  return withLock(async () => {
    const settings = await getSettings();
    if (settings.whitelist.includes(hostname)) return settings;

    // Allocate above every id the rule table actually holds, not from the stored counter alone.
    // A counter that drifted out of sync with the rule table is what produced the
    // "Rule with id N does not have a unique ID" failure.
    const existing = await getWhitelistRules();
    const ruleId = Math.max(
      WHITELIST_RULE_ID_START,
      settings.nextWhitelistRuleId || WHITELIST_RULE_ID_START,
      ...existing.map((rule) => rule.id + 1)
    );

    // Settings are written BEFORE the rule. If the worker dies between the two, the result is a
    // whitelist entry with no allow rule — the site stays protected, and reconcileWhitelistRules()
    // creates the rule on the next wake-up. The opposite order would leave a live allow rule that
    // nothing in the UI accounts for, silently disabling protection.
    const updated = {
      ...settings,
      whitelist: [...settings.whitelist, hostname],
      whitelistRuleIds: { ...settings.whitelistRuleIds, [hostname]: ruleId },
      nextWhitelistRuleId: ruleId + 1,
    };
    await setSettings(updated);
    await chrome.declarativeNetRequest.updateDynamicRules({ addRules: [whitelistRule(hostname, ruleId)] });
    return updated;
  });
}

async function removeWhitelistHostname(hostname) {
  return withLock(async () => {
    const settings = await getSettings();
    const ruleId = settings.whitelistRuleIds[hostname];

    // Remove the rule first here — the safe failure direction is the reverse of adding. If the
    // worker dies after this, the site is protected again (rule gone) and the leftover settings
    // entry is reconciled away on the next wake-up.
    if (ruleId !== undefined) {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [ruleId] });
    }

    const remainingRuleIds = { ...settings.whitelistRuleIds };
    delete remainingRuleIds[hostname];
    const updated = {
      ...settings,
      whitelist: settings.whitelist.filter((h) => h !== hostname),
      whitelistRuleIds: remainingRuleIds,
    };
    await setSettings(updated);
    return updated;
  });
}

async function setPaused(paused) {
  return withLock(async () => {
    const settings = await getSettings();
    return saveProtectionState(settings, { ...settings, paused });
  });
}

async function setCategory(category, enabled) {
  return withLock(async () => {
    const settings = await getSettings();
    return saveProtectionState(settings, {
      ...settings,
      categories: { ...settings.categories, [category]: enabled },
    });
  });
}

async function saveProtectionState(previous, updated) {
  await applyRulesetState(updated);
  try {
    await setSettings(updated);
  } catch (error) {
    await applyRulesetState(previous);
    throw error;
  }
  return updated;
}

async function setPopupMode(hostname, mode) {
  if (!isPlausibleHostname(hostname)) throw new Error('invalid hostname');
  return withLock(async () => {
    const settings = await getSettings();
    settings.popupModes = { ...settings.popupModes, [hostname]: mode };
    await setSettings(settings);
  });
}

async function resetAllSettings() {
  return withLock(async () => {
    // Clear by what the rule table actually contains, not by what settings remember, so a reset
    // also sweeps up any orphaned allow rule.
    const existing = await getWhitelistRules();
    const removeRuleIds = existing.map((rule) => rule.id);
    if (removeRuleIds.length) {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds });
    }
    const fresh = cloneDefaultSettings();
    fresh.nextWhitelistRuleId = Math.max(WHITELIST_RULE_ID_START, ...removeRuleIds.map((id) => id + 1));
    return saveProtectionState(await getSettings(), fresh);
  });
}

// The page guard stops most popups before a tab exists. This backstop follows new
// navigation targets, including noopener and blank tabs, without inspecting every request.
const pendingTabs = new Map();
let popupSettings;
let whitelistReconcilePromise;

function ensureWhitelistReconciled() {
  if (!whitelistReconcilePromise) {
    whitelistReconcilePromise = reconcileWhitelistRules().catch((error) => {
      whitelistReconcilePromise = null;
      throw error;
    });
  }
  return whitelistReconcilePromise;
}

function rememberTarget(tabId, sourceTabId) {
  if (!Number.isInteger(tabId) || !Number.isInteger(sourceTabId) ||
      tabId < 0 || sourceTabId < 0 || tabId === sourceTabId) return null;
  const previous = pendingTabs.get(tabId);
  if (previous && previous.sourceTabId === sourceTabId) return previous;

  const now = Date.now();
  for (const [id, target] of pendingTabs) {
    if (target.expires <= now) pendingTabs.delete(id);
  }
  if (pendingTabs.size >= 128) pendingTabs.delete(pendingTabs.keys().next().value);

  const target = { sourceTabId, expires: now + POPUP_TAB_WINDOW_MS, committed: false };
  pendingTabs.set(tabId, target);
  return target;
}

async function checkTarget(tabId, url, stage, details) {
  const target = pendingTabs.get(tabId);
  if (!target) return;
  if (target.expires <= Date.now() ||
      details?.transitionType === 'typed' || details?.transitionQualifiers?.includes('from_address_bar')) {
    pendingTabs.delete(tabId);
    return;
  }

  const hostname = hostnameFromUrl(url);
  const isBlank = !url || url === 'about:blank';
  if (!hostname && !isBlank) {
    // DNR can turn a blocked main-frame request into a browser error page.
    if (stage === 'done' && !url?.startsWith('chrome-error:')) pendingTabs.delete(tabId);
    return;
  }
  if (isBlank && stage !== 'done') return;
  if (target.committed) {
    if (stage !== 'done') return;
    if (details && !details.transitionQualifiers?.some((item) =>
      item === 'client_redirect' || item === 'server_redirect')) {
      pendingTabs.delete(tabId);
      return;
    }
  }

  const knownPopup = matchesAnyDomain(hostname, popupDomains);
  if (!target.policy) {
    const settingsPromise = popupSettings || (popupSettings = getSettings());
    target.policy = Promise.all([
      settingsPromise,
      chrome.tabs.get(target.sourceTabId).catch(() => null),
    ]).then(([settings, opener]) => {
      const host = hostnameFromUrl(opener?.url);
      const active = !settings.paused && settings.categories?.popups !== false &&
        !matchesAnyDomain(host, settings.whitelist || []);
      return { host, active, strict: popupModeForHost(host, settings.popupModes) === 'strict' };
    });
  }
  const { host, active, strict } = await target.policy;
  if (pendingTabs.get(tabId) !== target) return;

  const sameSite = isSameOrSubdomain(hostname, host) || isSameOrSubdomain(host, hostname);
  if (active && (knownPopup || (strict && !sameSite))) {
    pendingTabs.delete(tabId);
    await chrome.tabs.remove(tabId).catch(() => {});
  } else if (stage === 'done' && hostname) {
    target.committed = true;
    if (!active || !strict) pendingTabs.delete(tabId);
  }
}

function inspectTarget(tabId, url, stage, details) {
  checkTarget(tabId, url, stage, details).catch((error) => {
    console.warn('Doe Ads: popup tab check failed', error);
    popupSettings = null;
  });
}

chrome.tabs.onCreated.addListener((tab) => {
  if (rememberTarget(tab.id, tab.openerTabId)) {
    inspectTarget(tab.id, tab.pendingUrl || tab.url, 'created');
  }
});

chrome.webNavigation.onCreatedNavigationTarget?.addListener((details) => {
  if (rememberTarget(details.tabId, details.sourceTabId)) {
    inspectTarget(details.tabId, details.url, 'created');
  }
});

chrome.tabs.onRemoved.addListener((tabId) => pendingTabs.delete(tabId));

chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId === 0) inspectTarget(details.tabId, details.url, 'done', details);
});

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  if (details.frameId === 0) inspectTarget(details.tabId, details.url, 'start');
});

chrome.webNavigation.onErrorOccurred.addListener((details) => {
  if (details.frameId === 0) inspectTarget(details.tabId, details.url, 'done');
});

// Covers browsers that do not report navigation-target events, including URL changes
// in windows opened from an embedded player. The handler skips unrelated tabs immediately.
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.url && pendingTabs.has(tabId)) inspectTarget(tabId, change.url, 'start');
});

// ---------------------------------------------------------------------------------------
// Message handling from popup/options pages
// ---------------------------------------------------------------------------------------


chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Regular runtime.onMessage is only reachable from this same extension's own contexts
  // (popup.js/options.js) unless externally_connectable is declared, which it isn't — but
  // checking sender.id explicitly costs nothing and fails closed if that ever changes.
  if (!sender || sender.id !== chrome.runtime.id) {
    sendResponse({ ok: false, error: 'untrusted sender' });
    return false;
  }

  if (message?.type === 'getFrameSite' && sender.tab) {
    sendResponse({ hostname: hostnameFromUrl(sender.tab.url) });
    return false;
  }
  if (!sender.url?.startsWith(chrome.runtime.getURL('src/'))) {
    sendResponse({ ok: false, error: 'invalid sender' });
    return false;
  }

  (async () => {
    // Every branch is wrapped: an unhandled rejection here surfaces in the extension's Errors
    // panel as an opaque "Uncaught (in promise)" AND leaves sendResponse uncalled, so the UI
    // sits there believing the action succeeded. Failing loudly to the caller is better.
    try {
      switch (message && message.type) {
        case 'setPaused':
          if (typeof message.paused !== 'boolean') break;
          await setPaused(message.paused);
          sendResponse({ ok: true });
          return;
        case 'setCategory':
          if (!CATEGORY_IDS.includes(message.category) || typeof message.enabled !== 'boolean') break;
          await setCategory(message.category, message.enabled);
          sendResponse({ ok: true });
          return;
        case 'setLayoutMode':
          if (!isPlausibleHostname(message.hostname) || typeof message.enabled !== 'boolean') break;
          await withLock(async () => {
            const settings = await getSettings();
            const sites = new Set(settings.layoutSites);
            if (message.enabled) sites.add(message.hostname);
            else sites.delete(message.hostname);
            settings.layoutSites = [...sites];
            await setSettings(settings);
          });
          sendResponse({ ok: true });
          return;
        case 'setPopupMode':
          if (typeof message.hostname !== 'string' || !['strict', 'standard'].includes(message.mode)) break;
          await setPopupMode(message.hostname, message.mode);
          sendResponse({ ok: true });
          return;
        case 'addWhitelist':
          if (typeof message.hostname !== 'string') break;
          // Repair any drift between settings and the rule table before allocating a new id.
          await ensureWhitelistReconciled();
          await addWhitelistHostname(message.hostname);
          sendResponse({ ok: true });
          return;
        case 'removeWhitelist':
          if (typeof message.hostname !== 'string') break;
          await ensureWhitelistReconciled();
          await removeWhitelistHostname(message.hostname);
          sendResponse({ ok: true });
          return;
        case 'resetSettings':
          await resetAllSettings();
          sendResponse({ ok: true });
          return;
        default:
          break;
      }
      sendResponse({ ok: false, error: 'invalid message' });
    } catch (err) {
      const detail = (err && err.message) || String(err);
      console.error('Doe Ads: handling', message && message.type, 'failed —', detail);
      sendResponse({ ok: false, error: detail });
    }
  })();
  return true; // keep the message channel open for the async sendResponse above
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes[STORAGE_KEY]) return;
  popupSettings = null;
  pendingTabs.clear();
});

// ---------------------------------------------------------------------------------------
// Startup / install
// ---------------------------------------------------------------------------------------

// Versions <= 0.4.0 kept a lifetime blocked counter under its own storage key, maintained by a
// chrome.webRequest listener. Both are gone (see docs/PERMISSIONS.md), so remove the orphaned
// data on upgrade rather than leaving it in local storage forever.
const LEGACY_STATS_KEY = 'doeAdsStats';

async function dropLegacyStatsKey() {
  try {
    await chrome.storage.local.remove(LEGACY_STATS_KEY);
  } catch {
    // Nothing to clean up, or storage unavailable; not worth failing startup over.
  }
}

async function init() {
  await dropLegacyStatsKey();
  await withLock(async () => {
    const settings = await getSettings();
    await applyRulesetState(settings);
  });
  await ensureWhitelistReconciled();
}

function start() {
  init().catch((error) => console.error('Doe Ads: startup failed', error));
}

chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);
