# Permissions

| Permission | Use |
|---|---|
| `storage` | Saves filter preferences, paused sites, and strict popup choices on this device. |
| `declarativeNetRequest` | Lets the browser enforce bundled network filters and per-site pause rules. |
| `webNavigation` | Identifies tabs that a document opens and follows early redirects in those tabs. |
| `activeTab` | Reads the active site and its available request count when the toolbar popup opens. |
| HTTP and HTTPS host access | Runs the page guards and cosmetic stylesheet on websites and their embedded frames. |

On Chromium and Firefox, the optional `privacy` permission lets the Settings page set the
browser's WebRTC IP handling policy. The control asks for permission on first use, reads the
current policy, and preserves stronger or managed settings. Restore browser setting releases
Doe Ads' override. This control makes no IP lookup.

The optional Chromium `contentSettings` permission lets you block cookies or restore browser cookie rules. Firefox uses its optional `privacy` permission for this control.
