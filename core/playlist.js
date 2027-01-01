import { judge } from "./judge.js";

const TRACKS_PER_CALL = 50;

const DOUBTS = {
  mixed: "Another artist on this song is not on a list.",
  unconfirmed: "The list does not call this artist confirmed.",
};

// On a site without entry IDs, all copies of a song leave together, so they are one match.
export function review({ tracks, byPosition }, index, settings) {
  const matches = [];
  const seen = new Map();
  for (const track of tracks) {
    if (byPosition && seen.has(track.id)) {
      seen.get(track.id).copies++;
      continue;
    }
    const found = judge(track.artists, index, settings);
    if (!found) continue;
    const doubt = found.verdict === "mixed" ? DOUBTS.mixed : found.confirmed ? "" : DOUBTS.unconfirmed;
    const match = { track, artists: found.artists, doubt, copies: 1 };
    seen.set(track.id, match);
    matches.push(match);
  }
  return matches;
}

// A site without entry IDs gives songs with no entry. The song and the number of its copy then name the entry.
export async function readPlaylist(call, playlistId) {
  const first = await call("tracks", playlistId);
  const tracks = [...first.tracks];
  for (let { more } = first; more; ) {
    const page = await call("tracks", playlistId, more);
    tracks.push(...page.tracks);
    more = page.more;
  }
  const copies = new Map();
  for (const track of tracks) {
    if (track.entry) continue;
    copies.set(track.id, (copies.get(track.id) ?? 0) + 1);
    track.entry = `${track.id}#${copies.get(track.id)}`;
  }
  return { owned: first.owned, title: first.title, link: first.link, byPosition: Boolean(first.byPosition), tracks };
}

async function inGroups(items, run) {
  for (let start = 0; start < items.length; start += TRACKS_PER_CALL) await run(items.slice(start, start + TRACKS_PER_CALL));
}

// One song that the site refuses must not stop the others.
async function allOrOneByOne(songs, run) {
  try {
    await run(songs);
  } catch (error) {
    if (!error.refused) throw error;
    for (const song of songs) {
      await run([song]).catch((problem) => {
        if (!problem.refused) throw problem;
      });
    }
  }
}

const entriesIn = (tracks) => new Set(tracks.map((track) => track.entry));

export async function removeTracks(call, store, playlistId, entries, now = Date.now()) {
  const { owned, title, link, byPosition, tracks } = await readPlaylist(call, playlistId);
  if (!owned) throw new Error("You can change only a playlist that you own.");
  const ids = new Set(tracks.filter((track) => entries.has(track.entry)).map((track) => track.id));
  const leaves = (track) => (byPosition ? ids.has(track.id) : entries.has(track.entry));
  const chosen = tracks.filter(leaves).map(({ entry, id }) => ({ entry, id }));
  if (!chosen.length) return 0;
  const backup = {
    key: `${now}-${playlistId}`,
    when: now,
    playlistId,
    title,
    link,
    order: tracks.map((track) => ({ entry: track.entry, id: track.id, ...(leaves(track) && { gone: true }) })),
  };
  await store.save(backup);
  try {
    await inGroups(byPosition ? [...new Map(chosen.map((track) => [track.id, track])).values()] : chosen, (group) => call("remove", playlistId, group));
  } catch (error) {
    // If this read fails too, the backup marks too many songs. putBack ignores those that are present.
    const present = entriesIn((await readPlaylist(call, playlistId)).tracks);
    await keepOnlyGone(store, backup, present);
    throw error;
  }
  return chosen.length;
}

async function keepOnlyGone(store, backup, present) {
  for (const track of backup.order) if (present.has(track.entry)) delete track.gone;
  if (backup.order.some((track) => track.gone)) await store.save(backup);
  else await store.drop(backup.key);
}

// Safe to run again after a failure: it reads the stored backup and the playlist each time.
export async function putBack(call, store, key) {
  const all = await store.all();
  const backup = all.find((one) => one.key === key);
  if (!backup) throw new Error("This undo is already done.");
  const { playlistId, order } = backup;
  const { tracks, byPosition } = await readPlaylist(call, playlistId);
  const present = entriesIn(tracks);
  const others = all.filter((one) => one !== backup && one.playlistId === playlistId);
  const missing = () => order.filter((track) => track.gone && !present.has(track.entry));
  const before = missing().length;
  const end = async () => {
    const lost = missing().length;
    await keepOnlyGone(store, backup, present);
    return { restored: before - lost, lost };
  };
  if (byPosition) {
    await insertMissing(call, playlistId, order, tracks, present);
    return end();
  }

  // Other backups of this playlist can hold the same entry, so each gets the new entry ID.
  const replace = async (pairs) => {
    if (!pairs.length) return;
    const fresh = new Map(pairs.map(([track, entry]) => [track.entry, entry]));
    for (const one of [backup, ...others]) {
      const old = one.order.filter((track) => fresh.has(track.entry));
      for (const track of old) track.entry = fresh.get(track.entry);
      if (old.length) await store.save(one);
    }
    for (const entry of fresh.values()) present.add(entry);
  };

  // An entry that no backup knows came from an earlier try, or the user added the song again.
  const pair = (wanted, found) => {
    const left = [...found];
    return wanted.flatMap((track) => {
      const at = left.findIndex((one) => one.id === track.id);
      return at < 0 ? [] : [[track, left.splice(at, 1)[0].entry]];
    });
  };
  const known = entriesIn([backup, ...others].flatMap((one) => one.order));
  await replace(pair(missing(), tracks.filter((track) => !known.has(track.entry))));

  const add = async (group) => {
    const added = await call("add", playlistId, group.map((track) => track.id));
    // An answer with one entry for each song is in the order of the request, also if a video ID changed.
    if (added.length !== group.length) throw new Error("The site gave an answer that is not clear. Try again.");
    await replace(group.map((track, at) => [track, added[at]]));
  };
  await inGroups(missing(), (group) => allOrOneByOne(group, add));

  await inGroups(movesFor(order, present), (group) => call("move", playlistId, group));
  return end();
}

// Each song goes after the nearest earlier song of the old order that is in the playlist now.
async function insertMissing(call, playlistId, order, tracks, present) {
  const now = tracks.map((track) => track.entry);
  let place = 0;
  let group = [];
  const insert = async (songs) => {
    await call("insert", playlistId, songs.map((song) => song.id), place);
    const entries = songs.map((song) => song.entry);
    now.splice(place, 0, ...entries);
    for (const entry of entries) present.add(entry);
    place += songs.length;
  };
  const insertGroup = async () => {
    const songs = group;
    group = [];
    if (songs.length) await allOrOneByOne(songs, insert);
  };
  for (const track of order) {
    if (present.has(track.entry)) {
      await insertGroup();
      place = now.indexOf(track.entry) + 1;
    } else if (track.gone) {
      group.push(track);
      if (group.length === TRACKS_PER_CALL) await insertGroup();
    }
  }
  await insertGroup();
}

// Goes from the end to the start, so each successor is already in its place.
export function movesFor(order, present) {
  const moves = [];
  let before;
  for (const track of [...order].reverse()) {
    if (!present.has(track.entry)) continue;
    if (track.gone) moves.push(before ? { entry: track.entry, before } : { entry: track.entry });
    before = track.entry;
  }
  return moves;
}
