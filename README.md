# DoeAds — Browser Ad Blocker & Privacy Protection

DoeAds is a browser extension project focused on blocking intrusive advertisements, reducing unwanted tracking and keeping everyday browsing clean and responsive.

## About

DoeAds aims to provide lightweight ad blocking without requiring a VPN, proxy server or terminal-based setup for everyday use.

## Project goals

- Block matching advertising requests before unwanted resources are downloaded.
- Reduce visual advertising clutter and unwanted pop-ups.
- Minimize unnecessary CPU, memory and network overhead.
- Preserve normal website functionality.
- Give users control over their browsing experience.

## Browser support

The final compatibility list will be published after the source code and browser-specific packages are uploaded and tested. Compatibility with Chrome, Edge, Brave, Firefox and Safari must be verified individually.

## How it works

The intended filtering architecture combines network-level request filtering with cosmetic filtering where supported by the browser. Network filtering prevents matching resource requests; cosmetic filtering removes or hides unwanted page elements. Browser-specific APIs determine which filtering capabilities are available.

## Installation

### Chromium-based browsers

Once a compatible extension package is available:

1. Download and extract the extension package.
2. Open the browser's extension manager (for Chrome, use `chrome://extensions`).
3. Enable Developer mode.
4. Select **Load unpacked**.
5. Select the folder containing `manifest.json`.
6. Enable the extension.

Firefox and Safari require compatible browser-specific builds and installation procedures.

## Privacy and performance

DoeAds is intended to reduce unwanted network requests and unnecessary processing. It is not a VPN and does not provide IP masking or anonymity. Privacy behavior, permissions, data handling and performance claims must be verified against the released implementation.

## Testing and limitations

Test normal page loading, blocked network requests, cosmetic filtering, media playback and website compatibility. Some first-party ads, video ads and anti-ad-block systems may not be fully supported. No universal blocking rate or zero-overhead guarantee is claimed.

## Feedback

Report bugs and compatibility problems through [GitHub Issues](https://github.com/ThantThureinHtut/DoeAds/issues). Include browser version, extension version, affected website and reproduction steps, without sharing private browsing data or credentials.

## Project status

The extension source and verified release packages are pending upload. This README describes project goals rather than independently verified implementation features.

## License

A license has not yet been specified.
