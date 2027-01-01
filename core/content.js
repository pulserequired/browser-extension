import { sites } from "../sites/index.js";
import { call, onReady, onTrack, tellMode } from "./calls.js";
import { judge } from "./judge.js";
import { makeOverlay } from "./overlay.js";
import { allow, load, loadIndex, onChange } from "./settings.js";
import { settled } from "./settle.js";

const MOST_SKIPS_IN_A_ROW = 10;
const REFRESH_MS = 60 * 60 * 1000;

const site = sites.find(({ home }) => new URL(home).origin === location.origin);

let settings;
let index = new Map();
let playing;
let skipsInARow = 0;
let overlay;

async function callAccount(name, ...args) {
  if (!chrome.runtime?.id) throw new Error("The extension has an update. Reload the page.");
  const { value, problem, refused } = await chrome.runtime.sendMessage({ type: "account", site: site.id, name, args });
  if (problem) throw Object.assign(new Error(problem), { refused });
  return value;
}

function markRow(row) {
  const label = row.getAttribute("data-pulse-required");
  const { artists = [], mayHide } = label ? JSON.parse(label) : {};
  const found = judge(artists, index, settings);
  if (found) row.setAttribute("data-pulse-required-verdict", found.verdict);
  else row.removeAttribute("data-pulse-required-verdict");
  row.toggleAttribute("data-pulse-required-hide", Boolean(mayHide) && found?.verdict === "listed");
}

function markAll() {
  document.documentElement.setAttribute("data-pulse-required-results", settings.results);
  document.querySelectorAll("[data-pulse-required]").forEach(markRow);
}

async function judgePlaying() {
  // After an update of the extension, this old script gets no settings, so it must stop.
  if (!playing || !settings.skip || !chrome.runtime?.id) return;
  const track = playing;
  const found = judge(track.artists, index, settings);
  if (found?.verdict !== "listed") {
    skipsInARow = 0;
    return;
  }
  playing = undefined;
  const name = found.artists.map((artist) => artist.name).join(", ");
  const options = [{ text: `Always allow ${name}`, run: () => allow(found.artists) }];
  if (skipsInARow >= MOST_SKIPS_IN_A_ROW) {
    skipsInARow = 0;
    await call("pause");
    overlay.toast(`Paused. ${MOST_SKIPS_IN_A_ROW} AI songs came one after the other, and the next one is by ${name}.`, options);
    return;
  }
  const result = await call("skip", track.id).catch(() => "changed");
  if (result === "changed") return;
  skipsInARow++;
  overlay.toast(result === "skipped" ? `Skipped an AI song by ${name}.` : `Paused an AI song by ${name}. The next song did not start.`, options);
}

function pageArtists() {
  const found = new Map();
  for (const row of document.querySelectorAll("[data-pulse-required-verdict]")) {
    const { artists } = JSON.parse(row.getAttribute("data-pulse-required") ?? '{"artists":[]}');
    for (const { id, name } of judge(artists, index, settings)?.artists ?? []) found.set(id, name);
  }
  return [...found].map(([id, name]) => ({ id, name }));
}

const tellPage = () => overlay && tellMode({ skip: settings.skip });

function apply() {
  if (!overlay) return;
  markAll();
  judgePlaying();
}

async function update() {
  const latest = await load();
  if (!latest.agreed) return;
  settings = latest;
  if (!overlay) await start();
  tellPage();
  apply();
}

async function start() {
  overlay = makeOverlay({ site, call: settled(site.hasAccount ? callAccount : call), state: () => ({ settings, index }) });
  new MutationObserver((changes) => changes.forEach((change) => markRow(change.target))).observe(document, {
    subtree: true,
    attributeFilter: ["data-pulse-required"],
  });
  const refresh = () => chrome.runtime?.id && chrome.runtime.sendMessage({ type: "refresh-lists" });
  refresh();
  setInterval(refresh, REFRESH_MS);
  index = await loadIndex();
}

onReady(tellPage);
onTrack((track) => {
  playing = track;
  if (overlay) judgePlaying();
});

chrome.runtime.onMessage.addListener((message, sender, answer) => {
  if (!overlay) return;
  if (message?.type === "open-cleaner") overlay.openCleaner();
  answer({ site: site.id, artists: pageArtists() });
});

onChange(update, async () => {
  if (!overlay) return;
  index = await loadIndex();
  apply();
});
update();
