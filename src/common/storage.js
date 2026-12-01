// Thin wrapper over chrome.storage.local. Deliberately never touches chrome.storage.sync —
// whitelist/settings are local-only so they never leave the device via a Google account sync.

import { STORAGE_KEY, cloneDefaultSettings } from './constants.js';

const chrome = globalThis.browser || globalThis.chrome;

/**
 * Reads settings from storage, filling in any fields missing from a prior extension version
 * with defaults (so an update that adds a new field never crashes on `undefined`).
 */
export async function getSettings() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const defaults = cloneDefaultSettings();
  const saved = stored[STORAGE_KEY] || {};
  return {
    paused: typeof saved.paused === 'boolean' ? saved.paused : defaults.paused,
    categories: { ...defaults.categories, ...(saved.categories || {}) },
    layoutSites: Array.isArray(saved.layoutSites) ? saved.layoutSites : [],
    whitelist: Array.isArray(saved.whitelist) ? saved.whitelist : defaults.whitelist,
    popupModes: { ...defaults.popupModes, ...saved.popupModes },
    whitelistRuleIds: { ...defaults.whitelistRuleIds, ...(saved.whitelistRuleIds || {}) },
    nextWhitelistRuleId:
      typeof saved.nextWhitelistRuleId === 'number' ? saved.nextWhitelistRuleId : defaults.nextWhitelistRuleId,
  };
}

export async function setSettings(settings) {
  await chrome.storage.local.set({ [STORAGE_KEY]: settings });
}

/**
 * Subscribes to changes of the settings key. Callback receives the new settings object.
 * Deliberately scoped to STORAGE_KEY only, so an unrelated write never wakes settings listeners.
 */
export function onSettingsChanged(callback) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
    callback(changes[STORAGE_KEY].newValue);
  });
}
