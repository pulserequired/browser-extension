export const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 30 * 60 * 1000;
const LONGEST_DOWNLOAD_MS = 60_000;
const FEWEST_ARTISTS = 1000;
// A large size change can be real. It is accepted when the last good copy is this old.
const DOUBT_MS = 7 * DAY_MS;
const ARTIST_ID = /^(UC[\w-]{22}|[0-9A-Za-z]{22})$/; // YouTube channel or Spotify artist

export const listKey = ({ key, name }) => `list:${key ?? name}`;
export const problemKey = ({ key, name }) => `problem:${key ?? name}`;

// Stored form: { id: [name, 1 if the list calls the entry confirmed, else 0] }
export function readList(text, { read, fewest = FEWEST_ARTISTS, mostChars = Infinity }) {
  if (text.length > mostChars) throw new Error("the file is too large");
  const entries = {};
  for (const [id, artist, confirmed] of read(text)) {
    if (ARTIST_ID.test(id)) entries[id] = [String(artist ?? ""), confirmed ? 1 : 0];
  }
  const size = Object.keys(entries).length;
  if (size < fewest) throw new Error(`only ${size} usable entries`);
  return entries;
}

// The values are the entries of each list. Without the corrections of Ammit, known human artists would count as AI, so nothing does.
// "added" comes after the name match, so it can only add entries and confirmations.
export function mergeLists(lists, moreIds, corrections, added = [], ownCorrections = {}) {
  const index = new Map();
  if (!corrections) return index;
  const confirmedByName = new Map();
  const add = (id, name, confirmed) => {
    if (Object.hasOwn(corrections, id) || Object.hasOwn(ownCorrections, id)) return;
    const known = index.get(id);
    const entry = { name: known?.name || name, confirmed: Boolean(known?.confirmed || confirmed) };
    index.set(id, entry);
    const key = entry.name.toLowerCase();
    if (key) confirmedByName.set(key, confirmedByName.get(key) || entry.confirmed);
  };
  const addAll = (all) => {
    for (const entries of all) for (const [id, [name, confirmed]] of Object.entries(entries)) add(id, name, confirmed);
  };
  const addSameNames = () => {
    for (const [id, [name]] of Object.entries(moreIds ?? {})) {
      const key = name.toLowerCase();
      if (confirmedByName.has(key) && !index.has(id)) add(id, name, confirmedByName.get(key));
    }
  };
  addAll(lists);
  addSameNames();
  addAll(added);
  addSameNames();
  return index;
}

// One write for all lists, because each write makes every open tab read them again.
export async function refreshLists(lists, storage, download = fetch, now = Date.now()) {
  const stored = await storage.get(lists.flatMap((list) => [listKey(list), problemKey(list)]));
  const changes = {};
  await Promise.all(
    lists.map(async (list) => {
      if (now - (stored[listKey(list)]?.when ?? 0) < DAY_MS || now - (stored[problemKey(list)]?.when ?? 0) < RETRY_MS) return;
      try {
        const reply = await download(list.url, { signal: AbortSignal.timeout(LONGEST_DOWNLOAD_MS) });
        if (!reply.ok) throw new Error(`the server answered ${reply.status}`);
        const entries = readList(await reply.text(), list);
        const kept = Object.keys(stored[listKey(list)]?.entries ?? {}).length;
        const change = Object.keys(entries).length / (kept || Infinity);
        // A copy that is much smaller or larger than the last good one is not used.
        const recent = now - (stored[listKey(list)]?.when ?? 0) < DOUBT_MS;
        if (list.mostGrowth && kept && recent && (change > list.mostGrowth || change < 1 / list.mostGrowth)) throw new Error("its size changed too much");
        changes[listKey(list)] = { when: now, entries };
        changes[problemKey(list)] = null;
      } catch (error) {
        changes[problemKey(list)] = { when: now, text: `The ${list.name} list did not download: ${error.message ?? error}.` };
      }
    }),
  );
  if (Object.keys(changes).length) await storage.set(changes);
}
