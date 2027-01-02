import { api, corrections, downloads, lists, moreIds, ownCorrections } from "../lists.js";
import { listKey, mergeLists } from "./lists.js";

const DEFAULTS = {
  agreed: false, // on the first-run page. Until then, nothing runs on a music site.
  results: "mark", // "hide", "mark" or "show"
  skip: false,
  useUnconfirmed: true,
  allowed: {}, // artist ID to name
};

export const load = () => chrome.storage.local.get(DEFAULTS);
export const save = (change) => chrome.storage.local.set(change);

export async function loadIndex() {
  const stored = await chrome.storage.local.get(downloads.map(listKey));
  const entriesOf = (list) => stored[listKey(list)]?.entries;
  return mergeLists(lists.map(entriesOf).filter(Boolean), entriesOf(moreIds), entriesOf(corrections), [entriesOf(api)].filter(Boolean), entriesOf(ownCorrections));
}

export async function allow(artists) {
  const { allowed } = await load();
  await save({ allowed: { ...allowed, ...Object.fromEntries(artists.map(({ id, name }) => [id, name])) } });
}

export async function disallow(id) {
  const { allowed } = await load();
  delete allowed[id];
  await save({ allowed });
}

export function onChange(whenSettings, whenLists) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const keys = Object.keys(changes);
    if (keys.some((key) => key in DEFAULTS)) whenSettings();
    if (keys.some((key) => key.startsWith("list:"))) whenLists();
  });
}
