const ARTIST_PAGES = new Set(["MUSIC_PAGE_TYPE_ARTIST", "MUSIC_PAGE_TYPE_USER_CHANNEL"]);
const pageType = (endpoint) => endpoint.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType;
const textOf = (text) => (text?.runs ?? []).map((run) => run.text).join("");

export function* findAll(node, key) {
  if (!node || typeof node !== "object") return;
  for (const [name, value] of Object.entries(node)) {
    if (name === key) yield value;
    else yield* findAll(value, key);
  }
}
const findFirst = (node, key) => findAll(node, key).next().value;

// Also takes the artist from the "Go to artist" menu item, since an album card can name none.
export function artistsOf(data) {
  const linked = new Map();
  const unlinked = new Set();
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    const id = artistIdOf(node);
    if (id) linked.set(id, linked.get(id) || (typeof node.text === "string" ? node.text : ""));
    for (const [key, value] of Object.entries(node)) {
      if (key === "runs") for (const name of unlinkedArtists(value)) unlinked.add(name);
      if (key !== "contents") visit(value); // the songs in a "top result" card are rows of their own
    }
  };
  visit(data);
  return [...[...linked].map(([id, name]) => ({ id, name })), ...[...unlinked].map((name) => ({ id: "", name }))];
}

// The header of an artist page names its artist only in the title and the subscribe button.
export function artistOfHeader(header) {
  const id = header?.subscriptionButton?.subscribeButtonRenderer?.channelId;
  return id ? [{ id, name: textOf(header.title) }] : [];
}

function artistIdOf(node) {
  const endpoint = node.navigationEndpoint?.browseEndpoint;
  return endpoint && ARTIST_PAGES.has(pageType(endpoint)) ? endpoint.browseId : undefined;
}

// In "Song \u2022 A & B \u2022 Album", artists and separators take turns. Some artists have no link.
function unlinkedArtists(runs) {
  const parts = [[]];
  for (const run of runs) {
    if (run.text?.trim() === "\u2022") parts.push([]);
    else parts.at(-1).push(run);
  }
  return parts
    .filter((part) => part.some(artistIdOf))
    .flatMap((part) => part.filter((run, at) => at % 2 === 0 && !run.navigationEndpoint))
    .map((run) => run.text);
}

function trackOf(row) {
  const { playlistSetVideoId: entry, videoId: id } = row?.playlistItemData ?? {};
  if (!entry || !id) return null;
  return { entry, id, title: textOf(row.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text), artists: artistsOf(row) };
}

export function readTracks(items) {
  return {
    tracks: items.map((item) => trackOf(item.musicResponsiveListItemRenderer)).filter(Boolean),
    more: findFirst(items.map((item) => item.continuationItemRenderer), "continuationCommand")?.token,
  };
}

export const firstItems = (reply) => findFirst(reply, "musicPlaylistShelfRenderer")?.contents ?? [];

export function nextItems(reply) {
  const items = findFirst(reply, "continuationItems");
  if (!items) throw new Error("YouTube Music did not send the full playlist. Try again.");
  return items;
}

export function readHeader(reply) {
  const editable = findFirst(reply, "musicEditablePlaylistDetailHeaderRenderer");
  const header = findFirst(editable ?? reply, "musicResponsiveHeaderRenderer");
  if (!header) throw new Error("YouTube Music did not send the playlist. Try again.");
  return { owned: Boolean(editable), title: textOf(header.title) };
}

export function readPlaylists(reply) {
  const playlists = [];
  for (const card of findAll(reply, "musicTwoRowItemRenderer")) {
    const id = card.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId?.replace(/^VL/, "");
    const mine = [...findAll(card.menu, "playlistEditorEndpoint")].some((endpoint) => endpoint.playlistId === id);
    if (id && mine) playlists.push({ id, title: textOf(card.title) });
  }
  return { playlists, more: findFirst(reply, "nextContinuationData")?.continuation };
}
