// Tests the built extension on the real sites, signed out, in a new profile of Chrome, Brave, Edge or Firefox (BROWSER).
// Playlist changes go to a fake in the page, so no account changes. Usage: npm run test:live [-- <screenshot folder> <part of a check name>]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { fakeAccount } from "./fake-account.js";
import { fakeSpotify } from "./fake-spotify.js";
import { NAME } from "../core/name.js";
import { downloads } from "../lists.js";
import { openFirefox } from "./firefox.mjs";

const HOME = "https://music.youtube.com";
// The lists give the names of the AI artists at run time, so no file says that a named artist is AI.
const ai = { artist: "UCigKg03xV20rOG9sSfYZ3yg", song: "spg3DBD38L4" };
const human = { artist: "UCuAXFkgsw1L7xaCfnd5JJOw", name: "Rick Astley", song: "dQw4w9WgXcQ" };
const SPOTIFY = "https://open.spotify.com";
const spotifyAi = { id: "3h9rLaviiFj1TeEhdIRpP5" };
const TERMS = "https://pulserequired.com/terms/";
const PRIVACY = "https://pulserequired.com/privacy/";
const LISTENING_MS = 6000;
const LONGEST_ADS_MS = 120_000;
const PAGES_AT_ONCE = Number(process.env.PAGES) || 4; // more pages slow each other down until they miss their time limits
const LONGEST_LOAD_MS = 45_000;
const LONGEST_DOWNLOAD_MS = 90_000;
const POPUP = { width: 370, height: 600 };
const PLAYLIST_GAP_MS = 1000;
const TIMER_SLACK_MS = 50;
const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;
const [shots, only = ""] = process.argv.slice(2);
const BROWSERS = {
  chrome: `${process.env.ProgramFiles}/Google/Chrome/Application/chrome.exe`,
  brave: `${process.env.ProgramFiles}/BraveSoftware/Brave-Browser/Application/brave.exe`,
  edge: `${process.env["ProgramFiles(x86)"]}/Microsoft/Edge/Application/msedge.exe`,
};
const browserName = process.env.BROWSER || "chrome";

async function until(what, look, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((done) => setTimeout(done, 100))) {
    const value = await look().catch(() => undefined);
    if (value) return value;
  }
  throw new Error(`Not seen in ${ms} ms: ${what}`);
}

const shot = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png` });
const playing = (page) => page.evaluate(() => document.querySelector("#movie_player")?.getVideoData?.()?.video_id);
// Some ads last for many minutes, so this also uses the site's own button to skip an ad.
const adShows = async (page) => {
  await page.locator(".ytp-skip-ad-button, .ytp-ad-skip-button-modern").first().click({ timeout: 500 }).catch(() => {});
  return page.evaluate(() => document.querySelector("#movie_player")?.classList.contains("ad-showing"));
};
const rows = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("[data-pulse-required]")].map((row) => ({
      artists: JSON.parse(row.dataset.pulseRequired).artists.map((artist) => artist.name),
      verdict: row.dataset.pulseRequiredVerdict,
      visible: row.checkVisibility(),
    })),
  );
const rowsOf = (page, { name }, least) =>
  until(`${least} rows of ${name}`, async () => {
    const found = (await rows(page)).filter((row) => row.artists.includes(name));
    return found.length >= least && found;
  });

const openCleaner = () =>
  worker.evaluate(async () => {
    for (const tab of await chrome.tabs.query({})) await chrome.tabs.sendMessage(tab.id, { type: "open-cleaner" }).catch(() => {});
  });

const stored = (keys) => worker.evaluate((keys) => chrome.storage.local.get(keys), keys);
const store = (values) => worker.evaluate((values) => chrome.storage.local.set(values), values);

// A popup in a tab is itself the active tab, so it gets the tab of the site as the active one.
async function popupFor(site) {
  const tabId = await worker.evaluate(async (site) => {
    for (const tab of await chrome.tabs.query({})) {
      const reply = await chrome.tabs.sendMessage(tab.id, { type: "site" }).catch(() => undefined);
      if (reply?.site === site) return tab.id;
    }
  }, site);
  const popup = await context.newPage();
  await popup.setViewportSize(POPUP);
  await popup.addInitScript((id) => (chrome.tabs.query = async () => [{ id }]), tabId);
  await popup.goto(worker.url().replace("background.js", "popup.html"));
  return popup;
}

const noneMarked = (page, artist) => async () => {
  const found = (await rows(page)).filter((row) => row.artists.includes(artist.name));
  return found.length && found.every((row) => !row.verdict) && found.some((row) => row.visible);
};
const allHidden = (page, artist) => async () => {
  const found = (await rows(page)).filter((row) => row.artists.includes(artist.name) && row.verdict === "listed");
  return found.length && found.every((row) => !row.visible);
};
const allShownMarked = (page, selector) =>
  page.evaluate((selector) => {
    const shown = [...document.querySelectorAll(selector)].filter((row) => row.checkVisibility());
    return shown.length && shown.every((row) => row.dataset.pulseRequiredVerdict === "listed");
  }, selector);

// The signed-out player cannot play, so the page gets a player with the same marks as the real one.
async function fakePlayer(page, { sounds }) {
  await page.goto(SPOTIFY);
  await until("cards", async () => (await rows(page)).length > 5);
  await page.evaluate(
    ({ ai, sounds }) => {
      const human = "0gxyHStUsqpMadRV0Di1Qt";
      const songs = [["AI one", ai.id, ai.name], ["AI two", ai.id, ai.name], ["Human song", human, "Rick Astley"], ["Never", human, "Rick Astley"]];
      const bar = document.createElement("div");
      const next = document.createElement("button");
      const sound = document.createElement("audio");
      let paused = !sounds;
      Object.defineProperty(sound, "paused", { get: () => paused });
      window.fakeSound = {
        start() {
          paused = false;
          sound.dispatchEvent(new Event("playing"));
        },
      };
      const show = () => {
        const [title, id, name] = songs.shift();
        const link = Object.assign(document.createElement("a"), { href: `/artist/${id}`, textContent: name });
        bar.replaceChildren(title, link);
      };
      document.querySelectorAll('[data-testid="now-playing-widget"], [data-testid="control-button-skip-forward"]').forEach((old) => old.remove());
      bar.dataset.testid = "now-playing-widget";
      next.dataset.testid = "control-button-skip-forward";
      next.onclick = show;
      document.body.append(bar, next, sound);
      show();
    },
    { ai: spotifyAi, sounds },
  );
  return page.getByTestId("now-playing-widget");
}

const checks = {
  async "search hides AI rows"(page) {
    await page.goto(`${HOME}/search?q=${encodeURIComponent(ai.name)}`);
    const found = await rowsOf(page, ai, 4);
    await shot(page, "search-hide");
    assert.deepEqual(found.filter((row) => row.visible && row.verdict === "listed"), []);
  },
  async "an AI artist's own page keeps its songs"(page) {
    await page.goto(`${HOME}/channel/${ai.artist}`);
    const found = await rowsOf(page, ai, 4);
    await shot(page, "artist");
    assert.ok(found.some((row) => row.visible && row.verdict === "listed"));
    await until("the mark on the title of the page", () => allShownMarked(page, "ytmusic-immersive-header-renderer yt-formatted-string.title"));
  },
  async "a search for a human artist keeps the rows"(page) {
    await page.goto(`${HOME}/search?q=${encodeURIComponent(human.name)}`);
    const found = await rowsOf(page, human, 4);
    assert.ok(found.some((row) => row.visible));
    assert.deepEqual(found.filter((row) => row.verdict === "listed"), []);
  },
  async "playback skips an AI song"(page) {
    await page.goto(`${HOME}/watch?v=${ai.song}`);
    await page.evaluate(() => {
      window.started = [];
      document.addEventListener("playing", () => {
        const player = document.querySelector("#movie_player");
        const id = player.getVideoData().video_id;
        if (!player.classList.contains("ad-showing") && window.started.at(-1) !== id) window.started.push(id);
      }, true);
    });
    await until("a message", async () => (await adShows(page), page.getByText(/Skipped an AI song|Paused/).isVisible()), LONGEST_ADS_MS);
    await shot(page, "skip");
    // The next songs can be AI songs too, so this waits until one that is not on a list keeps on playing.
    const listed = () =>
      page.evaluate(() => {
        const id = document.querySelector("#movie_player").getVideoData().video_id;
        return [...document.querySelectorAll("ytmusic-player-queue-item")].find((row) => row.data?.videoId === id)?.dataset.pulseRequiredVerdict === "listed";
      });
    await until("a song that is not on a list", async () => {
      const id = await playing(page);
      await page.waitForTimeout(LISTENING_MS / 2);
      return id !== ai.song && id === (await playing(page)) && !(await adShows(page)) && !(await listed());
    }, LONGEST_ADS_MS);
    await shot(page, "after-skips");
    const started = await page.evaluate(() => window.started.length);
    assert.ok(started <= 3, `the skip started ${started} songs`);
  },
  async "playback keeps a human song"(page) {
    await page.goto(`${HOME}/watch?v=${human.song}`);
    await until("the song", async () => (await playing(page)) === human.song && !(await adShows(page)), LONGEST_ADS_MS);
    await page.waitForTimeout(LISTENING_MS);
    assert.equal(await playing(page), human.song);
  },
  async "Spotify search hides AI rows and keeps others"(page) {
    await page.goto(`${SPOTIFY}/search/${encodeURIComponent(spotifyAi.name)}`);
    const found = await rowsOf(page, spotifyAi, 5);
    await shot(page, "spotify-search");
    assert.deepEqual(found.filter((row) => row.visible && row.verdict === "listed"), []);
    await until("a visible row of another artist", async () => (await rows(page)).some((row) => row.visible && !row.verdict));
  },
  // Only a signed-in account gets these rows, so the page gets one with the same marks.
  async "Spotify hides an AI row of the signed-in search"(page) {
    await page.goto(`${SPOTIFY}/search/music`);
    await until("cards", async () => (await rows(page)).length > 5);
    await page.evaluate(({ id, name }) => {
      const cell = Object.assign(document.createElement("div"), { role: "gridcell" });
      cell.append(Object.assign(document.createElement("a"), { href: `/artist/${id}`, textContent: name }));
      const row = Object.assign(document.createElement("div"), { role: "row", id: "signed-in" });
      row.append(cell);
      document.querySelector("main").prepend(row);
    }, spotifyAi);
    await until("the hidden row", () => page.evaluate(() => document.querySelector("#signed-in").dataset.pulseRequiredVerdict === "listed" && !document.querySelector("#signed-in").checkVisibility()));
  },
  async "Spotify never hides a sponsored row"(page) {
    await page.goto(`${SPOTIFY}/search/music`);
    await until("cards", async () => (await rows(page)).length > 5);
    await page.evaluate(({ id, name }) => {
      const label = Object.assign(document.createElement("span"), { textContent: "Sponsored" });
      const artist = Object.assign(document.createElement("a"), { href: `/artist/${id}`, textContent: name });
      const row = Object.assign(document.createElement("div"), { role: "row", id: "paid" });
      row.append(label, artist);
      document.querySelector("main").prepend(row);
    }, spotifyAi);
    await until("the mark", () => page.evaluate(() => document.querySelector("#paid").dataset.pulseRequiredVerdict === "listed"));
    assert.ok(await page.locator("#paid").isVisible());
  },
  async "Spotify marks an AI artist's own page"(page) {
    await page.goto(`${SPOTIFY}/artist/${spotifyAi.id}`);
    const found = await rowsOf(page, spotifyAi, 3);
    await shot(page, "spotify-artist");
    assert.ok(found.some((row) => row.visible && row.verdict === "listed"));
  },
  async "Spotify playback skips two AI songs and keeps the next"(page) {
    const bar = await fakePlayer(page, { sounds: true });
    await until("the human song", async () => (await bar.textContent()).startsWith("Human song"));
    await page.getByText(`Skipped an AI song by ${spotifyAi.name}.`).waitFor();
    await page.waitForTimeout(LISTENING_MS / 2);
    assert.match(await bar.textContent(), /^Human song/);
  },
  async "Spotify playback leaves a song that this page does not play"(page) {
    const bar = await fakePlayer(page, { sounds: false });
    await page.waitForTimeout(LISTENING_MS);
    assert.match(await bar.textContent(), /^AI one/);
    await page.evaluate(() => window.fakeSound.start());
    await until("the human song", async () => (await bar.textContent()).startsWith("Human song"));
  },
};

// Nothing runs on a music site before the user agrees on the page that opens after the install.
async function agreeFirst() {
  const welcome = await until("the first-run page", async () => (await context.pages()).find((page) => page.url().endsWith("/welcome.html")));
  for (const address of [`${HOME}/search?q=music`, `${SPOTIFY}/search/music`]) {
    const page = await context.newPage();
    await page.goto(address);
    await page.waitForTimeout(LISTENING_MS);
    const touched = await page.evaluate(() => document.querySelectorAll("[data-pulse-required], [data-pulse-required-results]").length);
    assert.equal(touched, 0, `the extension acts on ${address} before the user agrees`);
    await page.close();
  }
  assert.equal(await welcome.getByRole("link", { name: "Terms", exact: true }).getAttribute("href"), TERMS);
  assert.equal(await welcome.getByRole("link", { name: "privacy policy" }).getAttribute("href"), PRIVACY);
  await shot(welcome, "welcome");
  await welcome.setViewportSize({ width: 320, height: 640 });
  await shot(welcome, "welcome-phone");
  const [wide, width] = await welcome.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert.ok(wide <= width, `the first-run page scrolls sideways: ${wide} of ${width}`);
  await welcome.getByRole("button", { name: `I agree. Start ${NAME}` }).click();
  await welcome.getByText(`${NAME} is on.`).waitFor();
  await welcome.close();
  console.log("ok   nothing runs before the user agrees on the first-run page");
}

async function defaultsOnly(page) {
  await page.goto(`${HOME}/watch?v=${ai.song}`);
  await until("the mark on the song that plays", async () => !(await adShows(page)) && (await allShownMarked(page, "ytmusic-player-bar yt-formatted-string.title, ytmusic-miniplayer .ytmusicTrackInfoTitle > span")), LONGEST_ADS_MS);
  await shot(page, "playing-mark");
  await page.goto(`${HOME}/search?q=${encodeURIComponent(ai.name)}`);
  await rowsOf(page, ai, 4);
  await until("marked rows", async () => (await rows(page)).some((row) => row.verdict === "listed" && row.visible));
  const bar = await fakePlayer(page, { sounds: true });
  await page.waitForTimeout(LISTENING_MS);
  assert.match(await bar.textContent(), /^AI one/);
}

// These change the settings or open the panel in all tabs, so each one runs alone.
const checksThatRunAlone = {
  async "the cleaner removes songs and puts them back"(page) {
    await page.goto(HOME);
    await until("the site", () => page.evaluate(() => Boolean(document.querySelector("ytmusic-app")?.networkManager)));
    await page.evaluate(fakeAccount, { ai, human });
    await openCleaner();
    const songs = () => page.evaluate(() => window.fakeSongs.map((song) => song.id).join(" "));
    const before = await songs();
    const turnOn = page.getByRole("button", { name: "I accept the risk. Turn it on" });
    await turnOn.waitFor();
    await shot(page, "cleaner-consent");
    assert.equal(await page.evaluate(() => window.fakeRequests.length), 0);
    await turnOn.click();
    await page.getByRole("button", { name: "Check all playlists" }).click();
    await page.getByText("Found 3 songs to review.").waitFor();
    await shot(page, "cleaner-home");
    await page.getByRole("button", { name: "Review 3: Mix" }).click();
    await page.getByRole("button", { name: "Tick all" }).click();
    await shot(page, "cleaner-review");
    await page.setViewportSize({ width: 320, height: 640 });
    await shot(page, "cleaner-review-phone");
    await page.setViewportSize({ width: 1300, height: 900 });
    assert.ok(await page.getByText(/Google can suspend your whole Google account/).isVisible());
    await page.getByRole("button", { name: "Remove 3 songs" }).click();
    await page.getByText("3 songs removed.").waitFor();
    assert.equal(await songs(), human.song);
    await page.getByRole("button", { name: "Put back: Mix" }).click();
    await page.getByText("3 songs put back.").waitFor();
    assert.equal(await songs(), before);
    const times = await page.evaluate(() => window.fakeRequests);
    const gaps = times.slice(1).map((time, at) => time - times[at]);
    assert.ok(Math.min(...gaps) >= PLAYLIST_GAP_MS - TIMER_SLACK_MS, `gaps between playlist requests: ${gaps.map(Math.round)}`);
    await page.getByRole("button", { name: "Turn off the playlist cleaner" }).click();
    await openCleaner();
    await turnOn.waitFor();
  },
  async "Spotify playlists: connect, remove and put back"(page) {
    await page.goto(SPOTIFY);
    await until("cards", async () => (await rows(page)).length > 5);
    // The source of the fake goes into the function, because an extension page of Firefox permits no eval.
    const useFake = new Function(
      "{ ai, human }",
      `const server = (${fakeSpotify})(["ai", "human", "ai"], (id) => (id === "ai" ? ai : human));
       globalThis.fakeServer = server;
       const real = globalThis.fetch;
       globalThis.fetch = (url, options) => (/spotify[.]com/.test(url) ? server.fetch(url, options) : real(url, options));
       chrome.identity.launchWebAuthFlow = async ({ url }) => server.authorize(url);`,
    );
    await worker.evaluate(useFake, { ai: spotifyAi, human: { id: "0gxyHStUsqpMadRV0Di1Qt", name: "Rick Astley" } });
    await openCleaner();
    await page.getByLabel("Client ID", { exact: true }).fill("0123456789abcdef0123456789abcdef");
    await shot(page, "spotify-connect");
    await page.setViewportSize({ width: 320, height: 640 });
    await shot(page, "spotify-connect-phone");
    await page.setViewportSize({ width: 1300, height: 900 });
    const signIn = page.getByRole("button", { name: "Sign in to Spotify" });
    assert.ok(await signIn.isDisabled(), "no sign-in before the user agrees to the terms");
    assert.equal(await page.getByRole("link", { name: "Terms", exact: true }).getAttribute("href"), TERMS);
    await page.getByRole("checkbox", { name: /I agree to the/ }).check();
    await signIn.click();
    await page.getByRole("button", { name: "Check: Mix" }).click();
    await page.getByText("Song ai (2 copies)").waitFor();
    await shot(page, "spotify-review");
    await page.getByRole("button", { name: "Tick all" }).click();
    assert.equal(await page.getByRole("link", { name: "Open on Spotify" }).first().getAttribute("href"), `${SPOTIFY}/playlist/p`);
    assert.ok(await page.getByText(/Spotify can limit your account/).isVisible());
    await page.getByRole("button", { name: "Remove 2 songs" }).click();
    await page.getByText("2 songs removed.").waitFor();
    const songs = () => worker.evaluate(() => globalThis.fakeServer.songs.join(" "));
    assert.equal(await songs(), "human");
    await page.getByRole("button", { name: "Put back: Mix" }).click();
    await page.getByText("2 songs put back.").waitFor();
    assert.equal(await songs(), "ai human ai");
    await page.getByRole("button", { name: /: Mix$/ }).first().click();
    await page.getByText("Song ai (2 copies)").waitFor();
    assert.equal(await page.getByText(/Spotify can limit your account/).count(), 0, "the warning is only before the first removal");
    await page.getByRole("button", { name: "Remove 2 songs" }).click();
    await page.getByText("2 songs removed.").waitFor();
    const kept = () => worker.evaluate(async () => {
      const local = await chrome.storage.local.get(null);
      return { spotify: local.spotify ?? null, copies: Object.values(local).filter((value) => value?.site === "spotify").length, session: Object.keys(await chrome.storage.session.get(null)) };
    });
    assert.deepEqual(await kept(), { spotify: { clientId: "0123456789abcdef0123456789abcdef" }, copies: 1, session: ["spotify-session"] });
    await page.getByRole("button", { name: "Disconnect Spotify" }).click();
    await shot(page, "spotify-disconnect");
    await page.getByRole("button", { name: "Delete the undo records and disconnect" }).click();
    await signIn.waitFor();
    assert.deepEqual(await kept(), { spotify: null, copies: 0, session: [] });
    assert.equal(await page.getByLabel("Client ID", { exact: true }).inputValue(), "");
  },
  async "the popup allows an artist and stops it"(page) {
    await page.goto(`${HOME}/search?q=${encodeURIComponent(ai.name)}`);
    await rowsOf(page, ai, 4);
    const popup = await popupFor("youtube-music");
    await popup.getByRole("button", { name: `Allow: ${ai.name}`, exact: true }).click();
    await until("rows with no mark", noneMarked(page, ai));
    await popup.getByRole("button", { name: `Stop: ${ai.name}`, exact: true }).click();
    await until("hidden rows", allHidden(page, ai));
    await popup.close();
  },
  async "the popup switches change the settings, and it reads well"(page) {
    await page.goto(HOME);
    await until("the site", () => page.evaluate(() => Boolean(document.querySelector("ytmusic-app")?.networkManager)));
    const popup = await popupFor("youtube-music");
    await popup.getByText(/artists from/).waitFor();
    for (const [name, value] of [["Mark", "mark"], ["Show", "show"], ["Hide", "hide"]]) {
      await popup.getByLabel(name).check();
      await until(name, async () => (await stored("results")).results === value);
    }
    for (const [name, key] of [["Skip AI songs", "skip"], [/Include unconfirmed artists/, "useUnconfirmed"]]) {
      for (const checked of [false, true]) {
        await popup.getByLabel(name).setChecked(checked);
        await until(key, async () => (await stored(key))[key] === checked);
      }
    }
    for (const colorScheme of ["light", "dark"]) {
      await popup.emulateMedia({ colorScheme });
      await shot(popup, `popup-${colorScheme}`);
      const [wide, width] = await popup.evaluate(() => [document.documentElement.scrollWidth, document.body.offsetWidth]);
      assert.ok(wide <= width, `the popup scrolls sideways: ${wide} of ${width}`);
    }
    await popup.getByRole("button", { name: "Clean playlists" }).click();
    await page.getByRole("dialog", { name: "Clean playlists" }).waitFor();
  },
  async "the switches for unconfirmed entries, shown rows and skip work"(page) {
    await page.goto(`${HOME}/search?q=${encodeURIComponent(ai.name)}`);
    await rowsOf(page, ai, 4);
    const lists = Object.entries(await stored(null)).filter(([key, list]) => key.startsWith("list:") && list.entries[ai.artist]);
    const unsure = structuredClone(Object.fromEntries(lists));
    for (const list of Object.values(unsure)) list.entries[ai.artist][1] = 0;
    await store(unsure);
    await store({ useUnconfirmed: false });
    await until("rows with no mark", noneMarked(page, ai));
    await store({ useUnconfirmed: true });
    await until("hidden rows", allHidden(page, ai));
    await store(Object.fromEntries(lists));
    await store({ results: "show" });
    await until("shown rows", () =>
      page.evaluate(() => [...document.querySelectorAll("[data-pulse-required-hide]")].every((row) => getComputedStyle(row).display !== "none")),
    );
    await shot(page, "search-show");
    await store({ results: "hide", skip: false });
    const bar = await fakePlayer(page, { sounds: true });
    await page.waitForTimeout(LISTENING_MS);
    assert.match(await bar.textContent(), /^AI one/);
    await store({ skip: true });
    await until("the human song", async () => (await bar.textContent()).startsWith("Human song"));
  },
  async "Always allow in the skip message stops the skips of that artist"(page) {
    const bar = await fakePlayer(page, { sounds: false });
    await page.evaluate(() => window.fakeSound.start());
    // The message of the second skip replaces the first one.
    await until("the human song", async () => (await bar.textContent()).startsWith("Human song"));
    await page.getByRole("button", { name: `Always allow ${spotifyAi.name}` }).first().click();
    await until("the allowed artist", async () => (await stored("allowed")).allowed?.[spotifyAi.id]);
    await store({ allowed: {} });
  },
  async "a song with an unlisted partner gets the AI? mark and stays"(page) {
    await page.goto(`${HOME}/search?q=${encodeURIComponent(ai.name)}`);
    await rowsOf(page, ai, 4);
    // YouTube Music keeps some rows in parts that it does not show, so this takes a row in a part that shows.
    const row = await page.evaluateHandle(() =>
      [...document.querySelectorAll('ytmusic-responsive-list-item-renderer[data-pulse-required-verdict="listed"]')].find((node) => node.parentElement.checkVisibility()),
    );
    await row.evaluate((node) => {
      const data = JSON.parse(node.dataset.pulseRequired);
      data.artists.push({ id: "", name: "Partner" });
      node.dataset.pulseRequired = JSON.stringify(data);
    });
    await until("the mark", async () => (await row.getAttribute("data-pulse-required-verdict")) === "mixed");
    assert.ok(await row.isVisible());
    await shot(page, "mixed");
  },
  async "the lists download again after a day"(page) {
    const keys = Object.keys(await stored(null)).filter((key) => key.startsWith("list:"));
    const old = Date.now() - TWO_DAYS_MS;
    const lists = await stored(keys);
    await store(Object.fromEntries(keys.map((key) => [key, { ...lists[key], when: old }])));
    await page.goto(HOME); // a page of a site asks for the refresh
    await until("new lists", async () => Object.values(await stored(keys)).every((list) => list.when > old), LONGEST_DOWNLOAD_MS);
  },
  async "marks stay after a navigation in the site and after a reload"(page) {
    const places = [
      ["album", `${HOME}/channel/${ai.artist}`, ai, 'ytmusic-two-row-item-renderer a[href*="browse/MPRE"]', "ytmusic-shelf-renderer ytmusic-responsive-list-item-renderer"],
      ["spotify-album", `${SPOTIFY}/artist/${spotifyAi.id}`, spotifyAi, 'main a[href*="/album/"]', 'main [data-testid="tracklist-row"]'],
    ];
    for (const [name, address, artist, album, songs] of places) {
      await page.goto(address);
      await rowsOf(page, artist, 1);
      await page.locator(album).first().click();
      await page.waitForURL((url) => url.href !== address);
      await until("marks on the songs of the album", () => allShownMarked(page, songs));
      await shot(page, name);
      await page.reload();
      await until("marks after a reload", () => allShownMarked(page, songs));
    }
  },
  async "the setting changes hidden rows to marked rows"(page) {
    await page.goto(`${HOME}/search?q=${encodeURIComponent(ai.name)}`);
    await rowsOf(page, ai, 4);
    await worker.evaluate(() => chrome.storage.local.set({ results: "mark" }));
    await until("marked rows", async () => (await rows(page)).some((row) => row.verdict && row.visible));
    await shot(page, "search-mark");
    await worker.evaluate(() => chrome.storage.local.set({ results: "hide" }));
    await until("hidden rows", async () => (await rows(page)).every((row) => !(row.verdict === "listed" && row.visible)));
  },
};

async function openChromium() {
  const context = await chromium.launchPersistentContext("", {
    executablePath: BROWSERS[browserName],
    headless: false, // YouTube Music refuses headless Chrome
    locale: "en-US",
    viewport: { width: 1300, height: 900 },
    ignoreDefaultArgs: ["--disable-extensions"],
    args: ["--window-position=-3000,0", "--mute-audio", "--autoplay-policy=no-user-gesture-required", "--enable-unsafe-extension-debugging"],
  });
  context.on("page", (page) => page.setDefaultNavigationTimeout(LONGEST_LOAD_MS));
  const browser = await context.browser().newBrowserCDPSession();
  await browser.send("Extensions.loadUnpacked", { path: fileURLToPath(new URL("../dist", import.meta.url)) });
  const worker = await until("the extension", async () => context.serviceWorkers()[0]);
  return { context, worker };
}

const open = () => {
  if (browserName !== "firefox") return openChromium();
  const addonPath = fileURLToPath(new URL("../dist-firefox", import.meta.url));
  const manifest = JSON.parse(readFileSync(`${addonPath}/manifest.json`));
  return openFirefox({ addonPath, geckoId: manifest.browser_specific_settings.gecko.id });
};

let context;
let worker;
let failed = 0;
// Errors of the extension itself. The sites write many errors of their own.
const errors = [];
const ours = (text) => /(chrome|moz)-extension:|pulse.required/i.test(text) && errors.push(text);
try {
  ({ context, worker } = await open());
  context.on("weberror", (error) => ours(error.error().stack ?? ""));
  context.on("console", (message) => message.type() === "error" && ours(`${message.text()} ${message.location().url}`));
  worker.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  await agreeFirst();
  await until("all lists", () =>
    worker.evaluate(async (lists) => Object.keys(await chrome.storage.local.get()).filter((key) => key.startsWith("list:")).length === lists, downloads.length),
  );
  const names = await worker.evaluate(async (ids) => {
    const lists = Object.entries(await chrome.storage.local.get()).filter(([key]) => key.startsWith("list:"));
    return ids.map((id) => lists.map(([, list]) => list.entries[id]?.[0]).find(Boolean));
  }, [ai.artist, spotifyAi.id]);
  [ai.name, spotifyAi.name] = names;
  assert.ok(ai.name && spotifyAi.name, "The lists no longer have the test artists.");
  const run = async ([name, check]) => {
    const start = Date.now();
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    try {
      await check(page);
      console.log(`ok   ${name} (${Date.now() - start} ms)`);
    } catch (error) {
      failed++;
      console.log(`FAIL ${name}\n     ${error.stack}`);
      await shot(page, `fail-${failed}`);
    }
    await page.close();
  };
  await run(["the defaults only mark, with no hide and no skip", defaultsOnly]);
  await store({ results: "hide", skip: true });
  const chosen = (group) => Object.entries(group).filter(([name]) => name.includes(only));
  const waiting = chosen(checks);
  const worksThrough = async () => {
    for (let check; (check = waiting.shift()); ) await run(check);
  };
  await Promise.all(Array.from({ length: PAGES_AT_ONCE }, worksThrough));
  for (const check of chosen(checksThatRunAlone)) await run(check);
  errors.push(...((await context.errors?.()) ?? []));
  for (const error of errors) console.log(`FAIL error of the extension: ${error}`);
  failed += errors.length;
} finally {
  await context?.close();
}
process.exitCode = failed ? 1 : 0;
