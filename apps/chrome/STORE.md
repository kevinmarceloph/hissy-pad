# HissyPad in the Chrome Web Store

Everything the store's developer dashboard asks for, ready to paste, and the steps in order. Prepared 2026-12-15; nothing here has been submitted. The dashboard's forms change now and then: where a field below is not there, or a new one is, go by the dashboard.

## What is ready

| what | where |
|---|---|
| The upload | `./pack.sh` writes `build/hissypad-chrome-<version>.zip` (12 files: the manifest, the popup's page, the options' page, the five scripts, the four icons) |
| Screenshot, 1280 by 800 | `store/screenshot-1280x800.png` |
| Small promo tile, 440 by 280 | `store/promo-440x280.png` |
| Store icon, 128 by 128 | `icons/icon-128.png` (it is in the zip; the dashboard reads it from there) |
| Privacy policy | https://hissypad.com/privacy.html |

The screenshot is put together, not taken from a screen: the card is the live site's, photographed in a browser with no account at the popup's size, and the page behind it and the browser's frame are drawn. A real one can replace it at any time (1280 by 800 or 640 by 400, PNG with no transparency or JPEG, up to five).

## Before the first upload

1. **Try it by hand against the live site.** `PLAN.md` (Capture, section 8) says what was never checked: the button, the right click and Alt+Shift+H pressed by hand, signed in at hissypad.com. Load `apps/chrome` unpacked (the README says how) and try each on an ordinary page, on a link, and on a page with something selected. A reviewer will do the same.
2. **Say what the extension does on the privacy page.** The page covers capture, but does not name the extension, and the store's reviewers look for it. A paragraph to add under "With an account" or "Where it is kept" (Kevin's words to change):

   > The Chrome extension sends nothing by itself. When you press its button, its key or its menu item, it opens HissyPad's capture page with the address and title of the page you are on, and what you have selected, and that page saves them as a line in your Inbox. It reads no page until you ask, and holds no account and no token. If you turn on its mark for pages that are already in HissyPad, it sees the address of each tab and looks it up in a list of your links that HissyPad hands it in the same browser; the list stays in the extension's storage, the addresses go nowhere, and turning the mark off forgets the list.

3. **Decide who can see it.** Public (anyone finds it in the store) or Unlisted (only with the link). Unlisted is a fair first step, and the dashboard can change it to Public later.

## The steps

1. Go to https://chrome.google.com/webstore/devconsole and sign in with the Google account that should own the listing. It cannot be moved to another account easily, so pick it on purpose. The account needs 2-Step Verification on.
2. Pay the one-time registration fee (US$5) and accept the developer agreement.
3. In the dashboard's Account page: set the publisher name ("HissyPad" or "Kevin Marcelo"), verify the contact email, and answer the trader question. Selling a subscription to sync makes HissyPad a trader under the EU's rules, which puts a contact address and phone number on the listing for visitors in the EU. Declaring non-trader hides them and keeps the extension out of nothing, but it should be true.
4. Optional, and worth it: verify hissypad.com as the publisher's site (Google Search Console, a DNS TXT record at the domain's registrar), so the listing shows the domain as its official site.
5. Run `./pack.sh`, then New item, and upload the zip.
6. Fill in the three tabs with what is below: Store listing, Privacy practices, Distribution.
7. Submit for review. A first review usually takes from a day to a week. The dashboard can publish by itself when the review passes, or wait for a press; pick the wait if Settings > Capture should get the store's link the same day.
8. After it is published: put the store's link in Settings > Capture (still not built, `PLAN.md` says so), in the README here in place of "Load it", and on the lander if the extension is to be named there.

## Store listing

**Name** (from the manifest): HissyPad

**Summary** (from the manifest's `description`, 132 characters at most; this is 107):

> Add the page you are on, a link or what you have selected to your HissyPad Inbox, then edit it right there.

**Description:**

> HissyPad is a freeform outline that is always open: one page for whatever matters next. This extension puts the page you are on in your HissyPad Inbox, so it is there when you sit down to sort things out.
>
> - The toolbar button, or Alt+Shift+H: the page's title and link. If you have selected something on the page, it goes under the line.
> - Right click, then "Add to HissyPad": on a link, that link. Anywhere else, the page and what is selected.
>
> The line is saved first. Then it opens right under the button, where you can change its words, move it to a pad, give it a day or an hour, or add lines under it. Done closes it, and so does a click anywhere else.
>
> What it does not do:
> - It reads no page until you press the button, the key or the menu item, unless you turn on the mark below.
> - It holds no account and no password. It saves as whoever is signed in to HissyPad in this browser, so sign in at hissypad.com first.
> - It sends no address anywhere but to your own HissyPad, and only when you save a page.
>
> Optional: a tick on the button when the page you are on is already in HissyPad. Turn it on in the extension's options. Chrome then asks to let the extension see your tabs' addresses; each is looked up in a list of your links kept in this browser, and is sent nowhere.
>
> You need a HissyPad account: https://hissypad.com
>
> The key can be changed at chrome://extensions/shortcuts.

**Category:** Workflow & Planning (under Productivity). Tools would also fit.

**Language:** English

**Graphics:** the store icon comes from the zip; upload `store/screenshot-1280x800.png` as the screenshot and `store/promo-440x280.png` as the small promo tile. The marquee tile (1400 by 560) is optional and not made.

**Additional fields:** Official URL: hissypad.com (offered once step 4 is done). Homepage URL: https://hissypad.com. Support URL: https://hissypad.com, or leave it empty and the listing shows the contact email.

## Privacy practices

**Single purpose:**

> Save the page the user is on, a link, or the text they selected as a line in their HissyPad Inbox, and open that line so it can be edited.

**Permission justifications:**

- `activeTab`:

  > When the user presses the toolbar button or its keyboard shortcut, the extension reads the address and title of the tab they pressed it on, so that page can be saved to their HissyPad Inbox. No tab is read before that.

- `scripting`:

  > Used once, on the tab where the user pressed the button, to read the text they have selected (window.getSelection) so it is saved under the page's line. It runs only after that press, only on that tab, and injects no other code.

- `contextMenus`:

  > Adds one item, "Add to HissyPad", to the right-click menu on pages, selections and links. Choosing it saves that page, selection or link.

- `storage`:

  > Keeps two things in the extension's own storage, on this device: whether the user turned on the mark for pages already saved, and, while it is on, the list of the links in their HissyPad, which the HissyPad site hands over in the same browser. Turning the mark off deletes the list.

- `tabs` (optional, asked for only when the user turns on "Mark pages that are already in HissyPad" in the options):

  > To show a tick on the toolbar button when the page of a tab is already saved, the extension reads the tab's address and looks it up in the list kept in its storage. The address is compared on the device and is not sent, logged or kept. Without this permission, which is off by default, no tab is read until the button is pressed.

- Host permission (`https://hissypad.com/*`, and the content script's matches, that and `https://hissypad.marcelo.ph/*`, the site's address before):

  > HissyPad's own site only. The extension's popup shows HissyPad's capture page in a frame, and needs the site as a host so the frame is signed in as the user is in this browser. A content script on the site's pages listens for two events from the HissyPad app: "the card was closed", so the extension can close its popup, and, when the user turned the mark on, the list of the links in their HissyPad. It reads nothing else from the page and runs on no other site.

**Remote code:** No. Every script the extension runs is in the package. Its popup shows a page of hissypad.com in a frame; that page runs as the site, with none of the extension's rights, and the extension loads and runs no code from it.

**Data usage.** Tick:

- **Website content**: the title and address of the page being saved, and the text selected on it.

Leave the rest unticked: no personally identifiable information, health, financial, authentication, personal communications or location data, and no user activity (no clicks, keys or scrolling are watched). "Web history" is the one to think about: the store means the list of pages a user visits. Since 1.2.0 the extension can see each tab's address, when the user turns the mark on, though it only compares it on the device. Tick it: the optional `tabs` permission is exactly what the store means by it, and over-declaring costs nothing but a line on the listing.

Then the three statements, all true, so tick all three:

- The data is not sold or handed to third parties, outside the approved uses.
- It is not used or transferred for purposes unrelated to the item's single purpose.
- It is not used or transferred to determine creditworthiness or for lending.

**Privacy policy URL:** https://hissypad.com/privacy.html

## Distribution

- **Payments:** Free. Nothing is bought in the extension; sync is sold on the site.
- **Visibility:** Public or Unlisted (see "Before the first upload").
- **Regions:** all.

## If the review asks

- **"Why is your site in a frame in the popup?"** The extension holds no sign-in on purpose. The site's capture page saves the line as the account signed in there, and what is handed to it goes in the address's fragment, which is in no request and no server log.
- **A test account.** The review may ask for one, since nothing can be saved signed out. The dashboard has a field for test instructions: give an account made for the review, never a real one.
- **Broad host permissions.** There are none: no `<all_urls>`. `tabs` is an optional permission, asked for from the options page when the user turns the mark on, never at install. If the install itself warns of anything, the zip is not the one from `pack.sh`.
- **"Why `tabs`?"** For the tick on the button of a page that is already saved; see its justification. It is off by default and the extension works in full without it.

## Updating it later

Raise `version` in `manifest.json` (the store refuses a version it has seen), run `./pack.sh`, and in the dashboard open the item, Package, Upload new package, then submit. A change to the permissions or to what data is handled also needs the Privacy practices tab brought up to date, and can make Chrome ask the people who have it to approve the update.

The fragment's keys (`url`, `title`, `note`, `window`) have to stay as the site's `readShare` reads them: an installed extension is updated by the store, on its own clock, not with the site.
