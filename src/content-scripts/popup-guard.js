(function doeAdsPageSettings() {
  'use strict';

  const STORAGE_KEY = 'doeAdsSettings';
  const { strictSites } = __DOE_ADS_FILTERS__;

  function matches(host, domain) {
    return !!host && (host === domain || host.endsWith('.' + domain));
  }

  const api = globalThis.browser || chrome;
  let site = getTopHostname();
  let settings = {};
  let settingsReady = false;
  let mode;
  let hidden;
  const disabledCurtains = new Set();
  let waitingForRoot = false;

  function getTopHostname() {
    try {
      return top.location.hostname;
    } catch {
      const origins = location.ancestorOrigins;
      const origin = origins?.[origins.length - 1];
      return origin && origin !== 'null' ? new URL(origin).hostname : null;
    }
  }

  function strictMode(host) {
    let domain = host;
    while (domain) {
      const override = settings.popupModes?.[domain];
      if (override === 'strict' || override === 'standard') return override;
      const dot = domain.indexOf('.');
      domain = dot === -1 ? '' : domain.slice(dot + 1);
    }
    return strictSites.some((entry) => matches(host, entry)) ? 'strict' : 'standard';
  }

  function publishMode() {
    if (mode) document.dispatchEvent(new CustomEvent('doe-ads:popup-mode', { detail: mode }));
  }

  // Check only the actual interaction target. Ads often use an empty, fixed layer above
  // the player; the player itself and ordinary dialogs have content or a visible surface.
  function checkCurtain(event) {
    if (!event.isTrusted || event.button !== 0 || disabledCurtains.size >= 48) return;
    const element = event.target;
    if (!element?.matches?.('div, span') || element.childElementCount || element.textContent.trim()) return;
    const inline = element.style;
    if (mode !== 'strict' && (inline.position !== 'fixed' || Number(inline.zIndex) < 10000)) return;
    const style = getComputedStyle(element);
    if (style.position !== 'fixed' || Number(style.zIndex) < 10000) return;
    const rect = element.getBoundingClientRect();
    if (rect.width < innerWidth * 0.8 || rect.height < innerHeight * 0.8) return;
    if (style.backgroundColor !== 'rgba(0, 0, 0, 0)' && Number(style.opacity) > 0.05) return;
    if (style.backgroundImage !== 'none') return;
    element.setAttribute('data-doe-ads-curtain', '');
    disabledCurtains.add(element);
  }

  function markRoot() {
    if (document.documentElement) {
      document.documentElement.toggleAttribute('data-doe-ads-hide', hidden);
      document.documentElement.toggleAttribute('data-doe-ads-guard', mode !== 'off');
    } else if (!waitingForRoot) {
      waitingForRoot = true;
      const observer = new MutationObserver(() => {
        if (!document.documentElement) return;
        observer.disconnect();
        markRoot();
      });
      observer.observe(document, { childList: true });
    }
  }

  function apply() {
    const host = site ?? location.hostname;
    const paused = settings.paused || (settings.whitelist || []).some((domain) => matches(host, domain));
    const nextMode = paused || settings.categories?.popups === false ? 'off' : strictMode(host);
    const nextHidden = settingsReady && site !== null && !paused && settings.categories?.cosmetic !== false &&
      !settings.layoutSites?.includes(site);

    if (nextMode !== mode) {
      mode = nextMode;
      publishMode();
      if (mode === 'off') window.removeEventListener('pointerdown', checkCurtain, true);
      else window.addEventListener('pointerdown', checkCurtain, { capture: true, passive: true });
    }

    if (mode === 'off' && disabledCurtains.size) {
      for (const element of disabledCurtains) element.removeAttribute('data-doe-ads-curtain');
      disabledCurtains.clear();
    }
    hidden = nextHidden;
    markRoot();
  }

  document.addEventListener('doe-ads:popup-mode-request', publishMode);
  apply();
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[STORAGE_KEY]) return;
    settingsReady = true;
    settings = changes[STORAGE_KEY].newValue || {};
    apply();
  });
  api.storage.local.get(STORAGE_KEY).then((stored) => {
    if (settingsReady) return;
    settingsReady = true;
    settings = stored[STORAGE_KEY] || {};
    apply();
  }).catch(() => {});

  // Some browsers hide ancestor origins; find the top-level site once for those frames.
  if (site === null) {
    api.runtime.sendMessage({ type: 'getFrameSite' }).then((response) => {
      site = response?.hostname || location.hostname;
      apply();
    }).catch(() => {});
  }
})();
