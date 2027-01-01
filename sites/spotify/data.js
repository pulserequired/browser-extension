const ARTIST_LINK = /\/artist\/([0-9A-Za-z]{22})$/;
const KEPT_PAGES = new Set(["playlist", "album", "track", "collection", "history", "queue", "user"]);

// One line for each artist: the ID, a space, the name.
export function linksOf(node) {
  const lines = new Set();
  for (const link of node.querySelectorAll('a[href*="/artist/"]')) {
    const id = link.getAttribute("href").match(ARTIST_LINK)?.[1];
    if (id) lines.add(`${id} ${link.textContent.replace(/\s+/g, " ").trim()}`);
  }
  return [...lines].join("\n");
}

export function artistsOf(lines) {
  const artists = new Map();
  for (const line of lines.split("\n").filter(Boolean)) {
    const at = line.indexOf(" ");
    const id = line.slice(0, at);
    artists.set(id, artists.get(id) || line.slice(at + 1));
  }
  return [...artists].map(([id, name]) => ({ id, name }));
}

// A page about one artist, album or playlist, or the user's own library, keeps its rows.
export function mayHide(path, artists) {
  const [kind, id] = path.replace(/^\/intl-[^/]+/, "").split("/").slice(1);
  return !KEPT_PAGES.has(kind) && !(kind === "artist" && artists.some((artist) => artist.id === id));
}
