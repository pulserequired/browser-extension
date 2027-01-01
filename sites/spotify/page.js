import { startPage } from "../../core/page.js";
import { artistsOf, linksOf, mayHide } from "./data.js";

const CARDS = ["top-result-card", "card-image"];
const PLAYING = '[data-testid="now-playing-widget"], [data-testid="now-playing-widget-v2"]';

const button = (name) => document.querySelector(`[data-testid="control-button-${name}"]`);

// The page has no data for a card, so its artist links are the data. A shelf with many cards is not a row.
function dataOf(row) {
  if (row.dataset.testid !== "tracklist-row") {
    if (row.querySelector('[data-testid="tracklist-row"]')) return undefined;
    if (row.querySelectorAll(CARDS.map((name) => `[data-testid="${name}"]`).join()).length > 1) return undefined;
  }
  return linksOf(row) || undefined;
}

// The widget has no track ID. Its links and text change with each track.
function currentId() {
  const widget = document.querySelector(PLAYING);
  return widget ? `${linksOf(widget)}\n${widget.textContent}` : undefined;
}

// The page shows the track of another device too. Only sound from this page has a media element that plays.
// The short videos behind a cover repeat, so they do not count.
const isSounding = () => [...document.querySelectorAll("video, audio")].some((media) => !media.paused && !media.loop);

startPage({
  rows: ["tracklist-row", "top-result-card"]
    .map((name) => `main [data-testid="${name}"]`)
    // Signed in, the search results are rows of a grid.
    .concat('main [data-testid="grid-container"] > *', 'main [role="listitem"]', 'main [role="row"]')
    .join(),
  dataOf,
  artistsOf,
  mayHide: (row, artists) => mayHide(location.pathname, artists),
  player: {
    watch(look) {
      document.addEventListener("playing", look, true);
      let last;
      new MutationObserver(() => {
        const id = currentId();
        if (id === last) return;
        last = id;
        look();
      }).observe(document, { childList: true, subtree: true, characterData: true, attributeFilter: ["href"] });
    },
    currentId,
    artists: async () => artistsOf(linksOf(document.querySelector(PLAYING))),
    next: () => button("skip-forward")?.click(),
    // If Spotify turns off its "next" button, a skip is not possible.
    isPlaying: () => isSounding() && !button("skip-forward")?.disabled,
    pause: () => isSounding() && button("playpause")?.click(),
  },
});
