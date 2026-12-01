# Implementation notes

- The browser evaluates static Declarative Net Request rules directly. Filter updates are bundled
  with each build, and toolbar counts are queried when the popup opens.
- Settings changes run in a single background queue. A site's high-priority `allowAllRequests`
  rule applies to its frame hierarchy after reload. Startup and whitelist edits reconcile saved
  paused sites with the rule table.
- The tab guard follows browser-reported opener relationships for eight seconds. It keeps at
  most 128 candidates and drops them after settings changes. It uses the source site's settings
  and checks for address-bar navigation before closing a target.
- The guard runs in the page's JavaScript world to intercept `window.open`, new-tab links, and
  form submissions. Page code shares that world and can interfere with the guard. Network
  rules and the background tab guard provide independent coverage.
- The cosmetic stylesheet is declared in the manifest. An isolated content script switches it
  on and off by changing root attributes. Overlay detection looks at the interacted element and
  is capped per frame. No periodic DOM scan runs during playback.
- Doe Ads accepts configuration messages from its own extension UI and keeps settings local.
  Its filters contain selectors and request patterns.
