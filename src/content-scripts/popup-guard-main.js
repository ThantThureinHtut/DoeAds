(function doeAdsPopupGuard() {
  'use strict';

  const { popupDomains, strictSites } = __DOE_ADS_FILTERS__;
  const open = window.open;
  const submit = HTMLFormElement.prototype.submit;
  const ownHost = location.hostname;
  const topHost = (() => {
    try {
      return top.location.hostname;
    } catch {
      // Cross-origin frames use ancestorOrigins where available.
    }
    const origins = location.ancestorOrigins;
    const origin = origins?.[origins.length - 1];
    return origin && origin !== 'null' ? new URL(origin).hostname : ownHost;
  })();
  const trustedProviders = [
    'accounts.google.com', 'apis.google.com', 'appleid.apple.com',
    'login.microsoftonline.com', 'www.paypal.com', 'checkout.stripe.com', 'js.stripe.com',
    'github.com', 'www.facebook.com', 'connect.facebook.net', 'platform.twitter.com', 'twitter.com', 'x.com',
  ];
  const currentTargets = new Set(['_self', '_top', '_parent', '_unfencedtop']);
  let mode = strictSites.some((site) => within(topHost, site)) ? 'strict' : 'standard';

  function within(host, domain) {
    return !!host && !!domain && (host === domain || host.endsWith('.' + domain));
  }

  function sameSite(host, reference) {
    return within(host, reference) || within(reference, host);
  }

  function parseURL(value) {
    try {
      return new URL(value, document.baseURI);
    } catch {
      return null;
    }
  }

  function targetName(value) {
    return String(value).toLowerCase();
  }

  // The state bridge carries strings so it also works across Firefox's script compartments.
  document.addEventListener('doe-ads:popup-mode', ({ detail }) => {
    if (detail === 'off' || detail === 'standard' || detail === 'strict') mode = detail;
  });
  document.dispatchEvent(new Event('doe-ads:popup-mode-request'));

  function shouldBlockScriptOpen(url, target) {
    const host = url?.hostname;
    if (popupDomains.some((domain) => within(host, domain))) return true;
    if (url && ['javascript:', 'data:'].includes(url.protocol)) return true;
    if (currentTargets.has(target) || (window.name && target === window.name.toLowerCase())) {
      return !!host && !sameSite(host, ownHost) && !sameSite(host, topHost);
    }
    if (mode === 'strict') return true;
    if (navigator.userActivation?.isActive === false) return true;
    if (!host || sameSite(host, ownHost) || sameSite(host, topHost)) return false;
    return !trustedProviders.some((domain) => within(host, domain));
  }

  window.open = function openWindow(url, target) {
    if (mode !== 'off' && shouldBlockScriptOpen(parseURL(url || 'about:blank'), targetName(target || '_blank'))) {
      return null;
    }
    return Reflect.apply(open, this, arguments);
  };

  function documentTarget() {
    return document.querySelector('base[target]')?.getAttribute('target') || '_self';
  }

  function shouldBlockLink(url, target, trusted) {
    if (popupDomains.some((domain) => within(url?.hostname, domain))) return true;
    if (mode !== 'strict') return false;
    if (currentTargets.has(target)) return false;
    return !trusted || !sameSite(url?.hostname, topHost);
  }

  function stop(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function checkLink(event) {
    if (mode === 'off' || event.defaultPrevented || event.button > 1) return;
    const link = event.composedPath().find((node) =>
      node?.matches?.('a[href], area[href], a[*|href]'));
    if (!link || link.hasAttribute('download')) return;

    const target = event.button === 1 || event.metaKey || event.ctrlKey || event.shiftKey
      ? '_blank'
      : targetName(link.getAttribute('target') || documentTarget());
    if (currentTargets.has(target)) return;

    const href = link.getAttribute('href') || link.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    const url = parseURL(href);
    if (shouldBlockLink(url, target, event.isTrusted)) stop(event);
    else if (mode === 'standard' && url?.hostname && !sameSite(url.hostname, ownHost) &&
        !link.childElementCount && !link.textContent.trim()) {
      // An empty positioned link can cover the whole player and open a rotating ad URL.
      const style = getComputedStyle(link);
      if (style.position !== 'fixed' && style.position !== 'absolute') return;
      const { width, height } = link.getBoundingClientRect();
      if (width >= 150 && height >= 150) stop(event);
    }
  }

  function checkForm(form, submitter, trusted) {
    const formTarget = submitter?.getAttribute('formtarget') ?? form.getAttribute('target');
    const target = targetName(formTarget || documentTarget());
    if (currentTargets.has(target)) return false;
    const action = submitter?.getAttribute('formaction') ?? form.getAttribute('action');
    return shouldBlockLink(parseURL(action || location.href), target, trusted);
  }

  window.addEventListener('click', checkLink, true);
  window.addEventListener('auxclick', checkLink, true);
  window.addEventListener('submit', (event) => {
    if (mode !== 'off' && checkForm(event.target, event.submitter, event.isTrusted)) stop(event);
  }, true);

  HTMLFormElement.prototype.submit = function submitForm() {
    if (mode === 'off' || !checkForm(this, null, false)) return Reflect.apply(submit, this, arguments);
  };
})();
