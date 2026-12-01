import { STRICT_POPUP_SITES } from './popup-sites.mjs';

// Hostname helpers shared by the background service worker and the options/popup UI.
// Content scripts keep their own tiny inlined copies (see content-scripts/*.js) to avoid
// module-loading edge cases inside injected content scripts.

/**
 * Extracts a lowercase hostname from a URL string, or null if the URL is unparsable.
 */
export function hostnameFromUrl(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * True if `hostname` equals `domain` or is a subdomain of it.
 * e.g. isSameOrSubdomain('ads.example.com', 'example.com') === true
 */
export function isSameOrSubdomain(hostname, domain) {
  if (!hostname || !domain) return false;
  return hostname === domain || hostname.endsWith('.' + domain);
}

/**
 * True if `hostname` matches any domain in `domainList` (exact or subdomain match).
 */
export function matchesAnyDomain(hostname, domainList) {
  if (!hostname) return false;
  for (const domain of domainList) {
    if (isSameOrSubdomain(hostname, domain)) return true;
  }
  return false;
}

export function popupModeForHost(hostname, overrides) {
  let domain = hostname;
  while (domain) {
    const mode = overrides?.[domain];
    if (mode === 'strict' || mode === 'standard') return mode;
    const dot = domain.indexOf('.');
    domain = dot === -1 ? '' : domain.slice(dot + 1);
  }
  return matchesAnyDomain(hostname, STRICT_POPUP_SITES) ? 'strict' : 'standard';
}

/**
 * Very small hostname validator for the "add to whitelist" input field.
 * Not a full RFC validator — just enough to reject obviously-wrong input before storing it.
 */
export function isPlausibleHostname(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim().toLowerCase();
  if (trimmed.length === 0 || trimmed.length > 253) return false;
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(trimmed);
}
