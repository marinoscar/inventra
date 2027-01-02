# 0007: On a phone, Inventra is an installable web app

Status: Proposed (2027-01-02)

## Context

The MVP needs an icon, a full screen, photos and push on a phone. The platform has an Android shell, which comes with E05. Issue #15 named this record 0004; that number was already taken.

## Decision

- The MVP ships as an installable web app (PWA). The platform's Android shell is looked at after E05. No Android app is published and nothing works offline.
- The manifest (`apps/web/vite.config.ts`) names the app, starts at `/`, is `standalone`, uses `#131313` for the status bar and splash, and has 192 and 512 px icons, a maskable one and an Apple touch icon (`apps/web/public/icons/`).

## Tested on devices

**No real phone has been tried yet.** What was checked is Chromium at a phone size: the manifest and icons load, Chromium reports no installability errors and the service worker registers. That says nothing about a phone's camera, push or sign-in. The owner fills in the table.

| Function | How it is built | Fallback | Android (device, result) | iPhone (device, result) |
|---|---|---|---|---|
| Install | Browser menu, "Install app" or "Add to Home Screen" | Use it in the browser | Not tested | Not tested |
| Full screen with the icon | `display: standalone` | Browser with its bars | Not tested | Not tested |
| Sign-in in the installed app | Google sign-in, a redirect and back | Use it in the browser | Not tested | Not tested |
| Take a photo | File input with `capture` | Choose a photo taken with the camera app | Not tested | Not tested |
| Choose several photos | File input with `multiple` | Add them one at a time | Not tested | Not tested |
| Live camera for barcodes | Not built (#36) | Take a photo of the barcode, or type it | Not available | Not available |
| Push | Web Push and `/sw.js`; needs HTTPS and the notifications slice. On iPhone only from the installed app (iOS 16.4 or later) | The in-app notification list and email | Not tested | Not tested |

## Consequences

- A live camera needs `camera=(self)` in `infra/nginx/app.d/permissions-policy.conf`, which is `camera=()` today. File inputs are not affected by it.
- The PNG icons are drawn from `public/icons/source.svg`. `npm run rename` recolours the SVG only, so redraw them after a rename.
- Receiving shared files on Android (#60) would be a `share_target` entry in `renderManifest`, with its POST answered by a `fetch` handler in `apps/web/src/sw.ts` or by an API route. It is not added here. A worker handler would need `/sw.js` to exist also with notifications off.
