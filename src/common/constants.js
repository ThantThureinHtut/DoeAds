// Shared constants used by the background service worker, content scripts, popup, and options page.
// Loaded as an ES module (background) or via classic <script> (popup/options) — keep this dependency-free.

export const STORAGE_KEY = 'doeAdsSettings';

export const RULESET_IDS = Object.freeze({
  ads: 'ads',
  trackers: 'trackers',
  popups: 'popups',
});

// Order matters only for display; cosmetic has no DNR ruleset (content-script only).
export const CATEGORY_IDS = Object.freeze(['ads', 'trackers', 'popups', 'cosmetic']);

// Dynamic whitelist "allow" rules start well above any static-ruleset id range we author by hand,
// and above the priority of every static block rule, so an allow rule always wins deterministically.
export const WHITELIST_RULE_ID_START = 100000;
export const WHITELIST_RULE_PRIORITY = 1000;
export const STATIC_RULE_PRIORITY = 1;

// The URL query-cleaning rule in rules/trackers.json. It redirects rather than blocks, so the
// popup's "blocked on this page" count must not include it.
export const QUERY_CLEANING_RULE_ID = 1999;

// How long after a tab is created we still consider it eligible for the popup-tab close heuristic.
export const POPUP_TAB_WINDOW_MS = 8000;

export const DEFAULT_SETTINGS = Object.freeze({
  paused: false,
  categories: Object.freeze({
    ads: true,
    trackers: true,
    popups: true,
    cosmetic: true,
  }),
  layoutSites: Object.freeze([]),
  whitelist: Object.freeze([]),
  popupModes: Object.freeze({}),
  // hostname -> dynamic DNR rule id, so whitelist removal can target the exact rule.
  whitelistRuleIds: Object.freeze({}),
  // Monotonically increasing counter for the next dynamic whitelist rule id (never reused,
  // so a removed-then-re-added hostname can't collide with a rule still being torn down).
  nextWhitelistRuleId: WHITELIST_RULE_ID_START,
});

export function cloneDefaultSettings() {
  return {
    paused: DEFAULT_SETTINGS.paused,
    categories: { ...DEFAULT_SETTINGS.categories },
    layoutSites: [...DEFAULT_SETTINGS.layoutSites],
    whitelist: [...DEFAULT_SETTINGS.whitelist],
    popupModes: { ...DEFAULT_SETTINGS.popupModes },
    whitelistRuleIds: { ...DEFAULT_SETTINGS.whitelistRuleIds },
    nextWhitelistRuleId: DEFAULT_SETTINGS.nextWhitelistRuleId,
  };
}
