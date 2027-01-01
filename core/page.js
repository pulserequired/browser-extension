import { answerCalls, onMode, tellTrack } from "./calls.js";
import { isSponsored } from "./dom.js";

const SKIP_WAIT_MS = 3000;
const SKIP_LOOK_MS = 100;
const LOOK_AGAIN_MS = 500;
const LOOKS_PER_TRACK = 10;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/* A site adapter gives:
   rows, dataOf(row), artistsOf(data), mayHide(row, artists),
   titles, only if some rows are titles: the mark of a title stands in the line of its text,
   player { watch(look), currentId, isPlaying, artists, next, pause },
   playlists, only if the site can change them { playlists, tracks, remove, add, move }: each call is one short request.
   "add" gives one entry ID for each song. An error with refused: true means that nothing changed. */
export function startPage(site) {
  let labelling = false;
  let skips = false;
  let look;
  answerCalls({ ...site.playlists, pause: site.player.pause, skip: (id) => skip(site.player, id) });
  onMode((mode) => {
    if (!labelling) labelRows(site);
    labelling = true;
    const starts = mode.skip && !skips;
    skips = mode.skip;
    if (!starts) return;
    // The artists of a track can need a request to the site, so the player is watched only for skips.
    look ??= watchPlayer(site.player, () => skips);
    look();
  });
}

function labelRows({ rows, titles, dataOf, artistsOf, mayHide }) {
  const labelled = new WeakMap();
  let address;
  const label = () => {
    const moved = address !== location.href;
    address = location.href;
    for (const row of document.querySelectorAll(rows)) {
      const data = dataOf(row);
      if (!moved && labelled.get(row) === data) continue;
      labelled.set(row, data);
      const artists = data ? artistsOf(data) : [];
      if (titles && row.matches(titles)) row.setAttribute("data-pulse-required-title", "");
      if (artists.length) row.setAttribute("data-pulse-required", JSON.stringify({ artists, mayHide: !isSponsored(row) && mayHide(row, artists) }));
      else row.removeAttribute("data-pulse-required");
    }
  };
  new MutationObserver(label).observe(document, { childList: true, subtree: true, characterData: true, attributeFilter: ["href"] });
  label();
}

function watchPlayer(player, wanted) {
  let newest = 0;
  const look = async () => {
    const mine = ++newest;
    for (let turn = 0; turn < LOOKS_PER_TRACK; turn++) {
      const id = wanted() ? player.currentId() : undefined;
      const artists = id ? await player.artists(id).catch(() => []) : [];
      if (mine !== newest || !wanted()) return;
      if (artists.length && player.isPlaying() && player.currentId() === id) {
        tellTrack({ id, artists });
        return;
      }
      await pause(LOOK_AGAIN_MS);
    }
  };
  player.watch(look);
  return look;
}

// A player can report one track more than once, and a second skip would lose the next song.
// The next track can also be an AI song, and its skip waits for the end of this one.
let current;
async function skip(player, id) {
  while (current) {
    if (current.id === id) return "changed";
    await current.done;
  }
  if (player.currentId() !== id) return "changed";
  const done = skipNow(player, id).finally(() => (current = undefined));
  current = { id, done };
  return done;
}

async function skipNow(player, id) {
  player.next();
  for (const end = Date.now() + SKIP_WAIT_MS; Date.now() < end; ) {
    await pause(SKIP_LOOK_MS);
    if (player.currentId() !== id) return "skipped";
  }
  player.pause();
  return "stopped";
}
