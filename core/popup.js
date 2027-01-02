import { api, downloads, lists, moreIds } from "../lists.js";
import { sites } from "../sites/index.js";
import { make } from "./dom.js";
import { problemKey } from "./lists.js";
import { allow, disallow, load, loadIndex, onChange, save } from "./settings.js";
import { matchToolbar } from "./toolbar-icon.js";

const $ = (id) => document.getElementById(id);
const inputs = [...document.querySelectorAll("input")];

async function showSettings() {
  const settings = await load();
  $("first").hidden = settings.agreed;
  $("ready").hidden = !settings.agreed;
  for (const input of inputs) {
    input.checked = input.type === "radio" ? settings[input.name] === input.value : settings[input.name];
  }
  const allowed = Object.entries(settings.allowed).map(([id, name]) => ({ id, name }));
  showArtists("allowed", allowed, "Stop", ({ id }) => disallow(id));
}

function showArtists(part, artists, action, run) {
  $(`${part}-part`).hidden = !artists.length;
  $(part).replaceChildren(
    ...artists.map((artist) => {
      const button = make("button", { textContent: action, ariaLabel: `${action}: ${artist.name}`, onclick: () => run(artist) });
      return make("li", { className: "row" }, make("span", { textContent: artist.name }), button);
    }),
  );
}

async function showLists() {
  const problems = Object.values(await chrome.storage.local.get(downloads.map(problemKey))).filter(Boolean);
  const { size } = await loadIndex();
  const names = [...lists, moreIds, api].map(({ name }) => name).join(", ");
  $("lists").textContent = [size ? `${size.toLocaleString()} artists from ${names}.` : "The lists are not ready, so nothing is blocked yet.", ...problems.map(({ text }) => text)].join(" ");
}

for (const input of inputs) {
  input.addEventListener("change", () => save({ [input.name]: input.type === "radio" ? input.value : input.checked }));
}

async function ask(type) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return chrome.tabs.sendMessage(tab.id, { type }).catch(() => undefined);
}

async function showSite() {
  const page = await ask("site");
  const site = sites.find(({ id }) => id === page?.site);
  $("clean").hidden = !site;
  $("open").hidden = Boolean(site);
  showArtists("found", page?.artists ?? [], "Allow", async (artist) => {
    await allow([artist]);
    showSite();
  });
}

$("clean").onclick = async () => {
  if (await ask("open-cleaner")) window.close();
  else showSite();
};
$("read").onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });
$("open-sites").replaceChildren(
  ...sites.map(({ service, home }) => make("button", { textContent: `Open ${service}`, onclick: () => chrome.tabs.create({ url: home }) })),
);
matchToolbar();
showSite();
showSettings();
showLists();
onChange(showSettings, showLists);
chrome.runtime.sendMessage({ type: "refresh-lists" }).then(showLists);
