# DoeAds — Browser Ad Blocker and Privacy Extension

DoeAds (Doe Ads) blocks network ads, ad trackers, unwanted pop-ups, and common ad spaces. The browser
matches bundled network rules before downloading blocked resources. Doe Ads uses no remote filter updates or background page scans.

## Install or update

### Download DoeAds 1.0.1

[![Download for Chromium](https://img.shields.io/badge/Download-Chromium-1A73E8?style=for-the-badge&logo=googlechrome&logoColor=white)](https://github.com/ThantThureinHtut/DoeAds/releases/download/v1.0.1/doeads-v1.0.1-chromium.zip)
[![Download for Firefox](https://img.shields.io/badge/Download-Firefox-B94700?style=for-the-badge&logo=firefoxbrowser&logoColor=white)](https://github.com/ThantThureinHtut/DoeAds/releases/download/v1.0.1/doeads-v1.0.1-firefox.zip)
[![Download for Safari](https://img.shields.io/badge/Download-Safari-0067A3?style=for-the-badge&logo=safari&logoColor=white)](https://github.com/ThantThureinHtut/DoeAds/releases/download/v1.0.1/doeads-v1.0.1-safari.zip)

[Browse all versions and release notes](https://github.com/ThantThureinHtut/DoeAds/releases)

Extract your ZIP and use the folder containing `manifest.json`. The folder names below are the output folders when you build from source.

| Browser | Folder | Local installation |
| --- | --- | --- |
| Dia, Chrome, Edge, Brave, Arc, Opera, Vivaldi | `dist/` | Open `chrome://extensions` (or `edge://extensions` in Edge), use developer mode and choose **Load unpacked**. For an existing installation in this project, click **Reload** on the Doe Ads card. |
| Firefox 140+ | `dist-firefox/` | Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, then select `manifest.json`. Permanent distribution requires a signed add-on. |
| Safari | `dist-safari/` | Package the folder using Xcode's Safari Web Extension packager, build and run the generated app, then enable Doe Ads in Safari settings and grant website access. |

Apple's packaging tool creates a host app for macOS and iOS. Firefox for Android uses Firefox's
add-on distribution. Mobile browsers without WebExtension installation cannot load these builds.

```sh
npm ci
npm run build
npm run validate
npm test
```

Use `npm run build -- chromium`, `firefox`, or `safari` to build one target. The project root
also works as an unpacked Chromium development build. Reload any pages already open after an
extension update so they receive the new page guard.

For Safari, select a current Xcode installation and run the following from the project.

```sh
xcrun safari-web-extension-packager --app-name "Doe Ads" --bundle-identifier com.doeads.extension dist-safari
```

## Toolbar controls

- The site switch pauses or resumes protection for the site shown at the top. Use **Reload page**
  when prompted so that the browser applies the new network policy to the document.
- **Strict popup blocking** stops extra tabs opened by site scripts and cross-site links that
  open in a new tab. It is on by default for Sagar TV. You can enable it for any other site.
  Turning it off returns to standard popup blocking, which permits ordinary links and common
  sign-in flows.
- **Pause on all sites** controls the entire extension. **Settings** controls individual filters
  and manages paused sites.
- In **Settings → Appearance**, choose **Light**, **Dark**, or **System** for both the popup and settings.

## Coverage

Network filters cover known ad, tracker, and popunder hosts plus specific ad endpoints. The
page guard stops other new-tab ads from scripts, links, and forms, and disables transparent
click-catching overlays when they intercept a click. Strict mode can also close a new tab
when it navigates away from its source site. A late redirect can briefly show an empty tab
before the browser reports its destination.

Coverage varies with how a site serves ads. In-stream ads mixed into the same video and ads
served through a site's normal content URL require site- or player-specific filters. Safari
uses its supported set of network rules, while Chromium and Firefox also have tracking-query
cleanup.

See [permissions](docs/PERMISSIONS.md), [implementation notes](docs/SECURITY.md), and
[rule sources](docs/ATTRIBUTION.md).
