# Attribution

The domain lists in `rules/ads.json`, `rules/trackers.json`, `rules/popups.json`, and the CSS
selectors in `rules/cosmetic-selectors.json` were independently authored for this project. No
text from any third-party filter list (e.g. EasyList, EasyPrivacy) is copied or redistributed
here.

The choice of *which* ad, tracking, and popup networks to cover was informed by:

- Publicly documented behavior of these advertising/analytics/attribution services (their own
  developer documentation, published integration guides, etc.).
- General patterns that are common knowledge across the ad-blocking community and reflected in
  well-known open-source projects such as EasyList and EasyPrivacy (both GPL-licensed) — used
  here only as background reference for *which categories of service exist*, not as a source of
  copied rule text.

If you extend these lists, keep entries as plain, specific, registered domains (never a bare TLD
wildcard) so `build/validate-rules.js` continues to pass and so blocking stays precise.

## Site-specific additions

Some entries were added after live diagnosis of a specific site's ad behavior, rather than from
general knowledge of a named ad network:

- `wheelszounds.com` (`rules/popups.json`) — a randomized, publisher-specific "on-click" ad
  network script observed being loaded directly by a video-streaming site; it attaches a
  page-wide click listener that opens popup/redirect tabs on a fraction of clicks anywhere on the
  page (which is why clicking video play/pause/fullscreen controls triggered it).
- `disgus.ru` (`rules/trackers.json`) — a domain typosquatting the real Disqus commenting service
  (`disqus.com`), observed loaded as a "comments" widget on the same site. Not confirmed
  malicious, but blocked defensively given the deceptive naming.

- `reviled.thirstacock.com` and `waust.at/s.js` were recorded in a public Sagar TV scan. The
  first is a popup-domain rule. The second uses the observed script path.
  [PhishDestroy Sagar TV domain scan](https://phishdestroy.io/domain/sagar-tv.cc/)
