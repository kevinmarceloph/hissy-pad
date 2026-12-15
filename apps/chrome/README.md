# HissyPad for Chrome

A toolbar button, a key and a right click that put the page you are on in your HissyPad Inbox, then open the saved line's card under the button so it can be edited right there. The design is in `PLAN.md` under "Capture" (section 8).

- **The button**, or **Alt+Shift+H**: the page's title and link, with what is selected as a line under it.
- **Right click > Add to HissyPad**: on a link, that link; anywhere else, the page and the selection.

The line's card (its words, its pad, its hour, the lines under it) opens in the popup under the button, since 2026-12-15 (a window of its own before). The line is saved before the card shows; Done or Cancel closes the popup, and so does a click anywhere else, with the line in the Inbox either way. A right click goes to the same popup; in a Chrome before 127, which cannot open it from a menu, it is a window as before.

It holds no account and no token. It shows `https://hissypad.com/capture.html` in a frame (`popup.html`), which saves as the account signed in to HissyPad in this browser, so sign in there first. What it sends is in the address's fragment, which is in no request and no server log.

## Load it

Until it is in the Chrome Web Store:

1. Open `chrome://extensions` and turn on Developer mode (top right).
2. Load unpacked, and pick this folder (`apps/chrome`).
3. Pin HissyPad from the puzzle icon so its button is on the toolbar.

It works the same in Edge, Brave and Arc. The key is changed at `chrome://extensions/shortcuts`.

## Change it

There is no build: the folder is the extension. After a change, press the reload arrow on its card at `chrome://extensions`. `link.js` has no chrome API and is tested from `apps/web/src/capture/share.test.ts`. To try it against a dev server, change `SITE` in `link.js` and the match in `manifest.json` to that server (do not commit that).

For the store: `./pack.sh` zips the files the browser loads (not the folder itself, and without `link.d.ts`, this README and `store/`) into `build/`, and `STORE.md` has the listing's words, the answers to the dashboard's forms and the steps. Raise `version` in `manifest.json` for every upload.
