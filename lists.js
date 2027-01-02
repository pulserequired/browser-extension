import { NAME } from "./core/name.js";

// The lists of AI artists. "read" gives [artist ID, name, true if the list calls the entry confirmed].
const RAW = "https://raw.githubusercontent.com";

export const lists = [
  {
    name: "Ammit",
    url: `${RAW}/CappyT/ammit/main/extension/data/blocklist-bundle.json`,
    read: (text) =>
      JSON.parse(text).artists.flatMap(({ name, channelId, spotifyId, confidence }) =>
        [channelId, spotifyId].filter(Boolean).map((id) => [id, name, confidence === "confirmed"]),
      ),
  },
];

// Ammit keeps one Spotify ID per name and drops weak entries. This list gives the other IDs of the names that it keeps.
export const moreIds = {
  name: "CennoxX",
  url: `${RAW}/CennoxX/spotify-ai-blocker/main/SpotifyAiArtists.csv`,
  read: (text) =>
    [...text.matchAll(/^(.*),([0-9A-Za-z]{22})\r?$/gm)].map(([, name, id]) => [id, name.replace(/^"(.*)"$/, "$1").replaceAll('""', '"'), false]),
};

// Our API has the sources with a licence that permits a copy. The direct lists keep what it cannot have.
export const api = {
  key: "api", // its place in the storage, which stays the same if the name changes
  name: NAME,
  url: "https://api.pulserequired.com/v1/snapshot.json",
  read: (text) => JSON.parse(text).entries.map(({ id, name, confirmed }) => [id, name, confirmed]),
  mostChars: 25 * 1024 * 1024,
  mostGrowth: 2,
};

// IDs of human artists that some of the lists have by mistake.
export const corrections = {
  name: "Ammit corrections",
  url: `${RAW}/CappyT/ammit/main/sources/overrides.json`,
  read: (text) => Object.entries(JSON.parse(text).drop).map(([id, reason]) => [id.replace(/^(sp|yt):/, ""), reason, true]),
  fewest: 1,
};

// Our own corrections also count against the lists that do not come from our API.
export const ownCorrections = {
  name: `${NAME} corrections`,
  url: "https://api.pulserequired.com/v1/removed.json",
  read: (text) => JSON.parse(text).corrected.map((id) => [id, "", true]),
  fewest: 0,
};

export const downloads = [...lists, moreIds, api, corrections, ownCorrections];
