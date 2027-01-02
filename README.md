# Pulse Required: AI Music Blocker

A free browser extension for Chrome, Brave, Edge and Firefox. It marks, hides or skips artists that public
lists name as AI, and removes their songs from your playlists. It compares artist IDs. It does not guess from the sound.

[Website](https://pulserequired.com/extension/) | [Terms](https://pulserequired.com/terms/) | [Privacy policy](https://pulserequired.com/privacy/)

| Function | Spotify web player | YouTube Music web |
|---|---|---|
| Mark or hide AI artists in search and on pages | Yes | Yes |
| Mark the song that plays | No | Yes |
| Skip AI songs in playback | Yes | Yes |
| Remove AI songs from your playlists, and put them back | Yes, after a one-time setup | Yes, after you accept a warning |

**Your account can be at risk.** A music service can limit or close an account that uses a tool like this.
The playlist cleaner for YouTube Music has the highest risk. Read the [terms](https://pulserequired.com/terms/) first.

## Install from the source

You need [Node.js](https://nodejs.org) 22 or later.

1. Run `npm ci`, then `npm run build`.
2. In Chrome, Brave or Edge, open the extensions page (`chrome://extensions`) and turn on **Developer mode**.
3. Select **Load unpacked** and choose the folder `dist`.
4. Read the page that opens, and agree. Then reload the tabs of Spotify and YouTube Music that are open.

For Firefox, see [Load a build in a browser](#load-a-build-in-firefox).

## A listed artist is not AI?

Select **Allow** next to the artist in the extension. Then tell the owner of the list, or use the contact
button in the [privacy policy](https://pulserequired.com/privacy/#contact). Do not open an issue that names a person as AI.

# How it works

One extension for all music sites. `core/` holds everything that sites share. Each site is an adapter.

## Rules

- It compares artist IDs, never only names.
- It does nothing on a music site until the user agrees on the first-run page (`core/welcome.html`).
- At the start, it only marks. The user turns on hide and skip.
- It reads the player only while skip is on. Only then can the YouTube Music page script ask for artists.
- It never hides a card with a "Sponsored" label. No live page had such a card to test this (2026-12-31).
- The YouTube Music playlist cleaner is off until the user accepts a warning.
- If another artist on a song is not on a list, the extension marks it "AI?". It does not hide or skip it.
- An AI artist's own page, album and playlist pages, your library and the queue page only get marks. No row goes away there.
- On Spotify, the side panels get no marks. Hidden search results can leave an empty space.
- It skips only what plays in the tab, not a paused song or a song on another device.
- On YouTube Music, it never skips an ad. On Spotify, it does nothing while the "next" button is off.
- After 10 skips in a row, it pauses the music.
- In a playlist, it ticks only the artists that a list calls confirmed and that have no unlisted partner.
- After a change, it waits some seconds before it reads the playlist again, because the site can send old data.
- **Put back** gives the songs their old places. The user can forget an undo copy. `undoDays` in `site.js` sets when a copy goes away.
- **Allow** in the popup or **Always allow** in the skip message stops the rules for that artist. The popup can undo it.

## Spotify playlists

`sites/spotify/account.js` uses the official Spotify Web API. The tokens stay in `storage.session`, so the user signs in again after a restart of the browser.
Each user makes a Spotify app and gives its Client ID,
because Spotify limits an app of this kind to a few users. The sign-in uses PKCE, so there is no secret. The panel shows the steps.

- Spotify has no ID for an entry of a playlist. All copies of a song thus leave together, and **Put back** uses positions.
- The sign-in address comes from `identity.getRedirectURL()`, and the panel shows it. It contains the extension ID.
- Each store gives an ID of its own. Thus an unpacked build, Chrome, Edge and Firefox can each have a different address.
  A person who uses more than one of them adds each address to the same Spotify app.
- `PUBLIC_KEY` in `build.mjs` sets the ID of an unpacked build. In Firefox, `GECKO_ID` sets the address.

## Lists

`lists.js` names the downloads. The browser gets them once a day:

- [Our API](https://api.pulserequired.com/v1/sources.json): the lists with a licence that permits a public copy.
- [Ammit](https://github.com/CappyT/ammit) (GPL-3.0) and [CennoxX](https://github.com/CennoxX/spotify-ai-blocker) (MIT), from GitHub.
  They include sources that our API cannot have, so the extension reads them from their owners.

- Ammit already merges loved.music, eye-wave and CennoxX, and drops weak entries. Our API adds back the loved.music
  entries, because a person reviewed each one. It does not use eye-wave or CennoxX.
- Thus a CennoxX ID counts only if Ammit or our API has an artist of the same name.
- The extension also removes the known errors that Ammit records. Until it has that file, it blocks nothing.
- Our API also has our own corrections. They remove an artist from each list.
- If an entry is wrong, tell us and the owner of the list.

## Add a site

1. Make a folder in `sites/` with `site.js` (name, address, look, and the cleaner warning) and `page.js`.
2. In `page.js`, call `startPage` with an adapter. `core/page.js` names its parts.
3. Add the site to `sites/index.js`.
4. If the site has a new form of artist ID, add it to `ARTIST_ID` in `core/lists.js`.

`core/` must not name a site. A site that needs a sign-in of its own for playlists sets `hasAccount: true`
and gets an account in `core/background.js`.

After the first release in a store, a new required site stops the extension for each user until they accept it.
Then use `optional_host_permissions` for new sites.

## Test

- `npm test`: the rules, the lists, undo, the page script and the data of each site.
- `npm run test:live`: the built extension on the real sites, signed out, in a new profile. Playlists, the
  Spotify player and the Spotify servers are fakes, so no account changes. It uses Chrome. Set the
  environment variable `BROWSER` to `brave`, `edge` or `firefox` to use another browser.
  To run two browsers at the same time, set `PAGES` to `2` for each.
- For Firefox, `test/firefox.mjs` gives the part of the Playwright API that the test uses, on Selenium and WebDriver
  BiDi. Playwright cannot open the pages of an extension in Firefox. The first run downloads geckodriver.

## Load a build in Chrome, Brave or Edge

- Your own profile: a person does **Load unpacked**. Chrome ignores the `--load-extension` switch. After a new build, select **Reload** on that page.
  Each profile loads the files in `dist`, which a build writes again.
- A test profile: start the browser on a new profile with `--remote-debugging-pipe` and
  `--enable-unsafe-extension-debugging`, then call `Extensions.loadUnpacked`, as `test/live.mjs` does.
  A tool that hooks `msedge.exe`, for example MSEdgeRedirect, stops this start of Edge.

## Load a build in Firefox

Firefox 142 or later. The release version of Firefox removes a build of this kind when it closes.

- Your own profile: a person opens `about:debugging#/runtime/this-firefox`, selects **Load Temporary Add-on**, then
  the file `dist-firefox/manifest.json`. After a new build, select **Reload** on that page.
- A test profile: `npx web-ext run -s dist-firefox` starts Firefox on a new profile with the build.
- Firefox puts the button of the extension in the **Extensions** menu of the toolbar, until the user pins it.
- The user can turn off the access to a site on `about:addons`. The extension then does nothing on that site.

## Make the packages for the stores

The name of the extension is `NAME` in `core/name.js`. For the stores, `build.mjs` adds "AI Music Blocker" to it.

The release build uses Node.js 24 and npm 11. It operates on Windows and Linux. There are no other tools to install.

1. Run `npm ci`.
2. Run `npm test`.
3. Run `npm run package`. It builds `dist/` and `dist-firefox/`, then writes the files to `packages/`.
4. Run `npm run lint`. It must show no error and no warning.

| File in `packages/` | Store | Content |
|---|---|---|
| `chromium-<version>.zip` | Chrome Web Store and Edge Add-ons | The files of `dist/`, with no `key` in the manifest |
| `firefox-<version>.zip` | addons.mozilla.org | The files of `dist-firefox/` |
| `firefox-source-<version>.zip` | Source code for the Mozilla reviewers | The files of this repository |

The Chrome Web Store refuses a `key` in the first upload of an extension. It then gives the extension its ID.
After that upload, open the **Package** tab, select **View public key**, and
[put the key](https://developer.chrome.com/docs/extensions/reference/manifest/key) in `PUBLIC_KEY`.
An unpacked build then has the ID of the store. Never put a private key in this repository.

### For a reviewer

1. Unpack the source package. Run `npm ci`, then `npm run build`.
2. Compare `dist-firefox/` with the package. The files are the same.

- [esbuild](https://github.com/evanw/esbuild/tree/v0.28.2) puts the modules together. It removes spaces only from `crate.js`.
- `crate.js` is the code in `core/crate.js` and `core/crate/`, with [three.js r188](https://github.com/mrdoob/three.js/tree/r188).
  It draws the crate on the first-run page, and it starts when the pointer moves over the picture. No music site loads it.
- `unlimitedStorage` is for the artist lists and the undo copies. One list can have 25 MB, and the usual limit is 10 MB.
- The package has the licenses of this extension (`LICENSE`), Archivo (`brand/OFL.txt`) and three.js (`brand/three-LICENSE.txt`).

## License

[GPL-3.0](LICENSE). The lists are not part of this repository, and each has a licence of its own.
Not a product of Spotify, Google or Mozilla, and not endorsed by them.
