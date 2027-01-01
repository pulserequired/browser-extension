import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { artistOfHeader, artistsOf, firstItems, nextItems, readHeader, readPlaylists, readTracks } from "../sites/youtube-music/data.js";

// A real public playlist reply, cut to two songs.
const reply = JSON.parse(readFileSync(new URL("playlist.json", import.meta.url)));
const link = (browseId, type) => ({ browseEndpoint: { browseId, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: `MUSIC_PAGE_TYPE_${type}` } } } });

test("reads the songs, all their artists and the next page", () => {
  const { tracks, more } = readTracks(firstItems(reply));
  assert.equal(tracks.length, 2);
  assert.deepEqual(tracks[0], {
    entry: "1340FCE24CA0D6A9",
    id: "fOT0BUpITw8",
    title: "BELLAKEO",
    artists: [{ id: "UCzmabbKsmXlWnI9N2kKQ4lA", name: "Peso Pluma" }, { id: "UCI99G32byWj1aH13pbxnTEw", name: "Anitta" }],
  });
  assert.ok(more);
  const continuationItems = firstItems(reply).slice(0, 1);
  const last = readTracks(nextItems({ onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems } }] }));
  assert.deepEqual([last.tracks.length, last.more], [1, undefined]);
});

test("only an editable header means that the user owns the playlist", () => {
  const header = readHeader(reply);
  assert.equal(header.owned, false);
  assert.ok(header.title);
  const mine = { musicEditablePlaylistDetailHeaderRenderer: { header: { musicResponsiveHeaderRenderer: { title: { runs: [{ text: "Mine" }] } } } } };
  assert.deepEqual(readHeader(mine), { owned: true, title: "Mine" });
});

test("artists: menu item gives an ID, albums and card songs do not", () => {
  const data = {
    title: { runs: [{ text: "Album", navigationEndpoint: link("MPREb_1", "ALBUM") }] },
    menu: { items: [{ text: { runs: [{ text: "Go to artist" }] }, navigationEndpoint: link("UC1", "ARTIST") }] },
    contents: [{ text: "Other", navigationEndpoint: link("UC2", "ARTIST") }],
  };
  assert.deepEqual(artistsOf(data), [{ id: "UC1", name: "" }]);
});

test("artists: a partner without a link counts, other text does not", () => {
  const runs = [{ text: "Song" }, { text: " \u2022 " }, { text: "Bot", navigationEndpoint: link("UC1", "ARTIST") }, { text: " & " }, { text: "Human" }, { text: " \u2022 " }, { text: "3:10" }];
  assert.deepEqual(artistsOf({ subtitle: { runs } }), [{ id: "UC1", name: "Bot" }, { id: "", name: "Human" }]);
});

test("a reply without the playlist is an error, not an empty playlist", () => {
  assert.throws(() => readHeader({}));
  assert.throws(() => nextItems({}));
});

test("playlists: keeps only those that the user can edit", () => {
  const card = (id, items) => ({
    musicTwoRowItemRenderer: {
      title: { runs: [{ text: id, navigationEndpoint: { browseEndpoint: { browseId: `VL${id}` } } }] },
      menu: { menuRenderer: { items } },
    },
  });
  const edit = (playlistId) => [{ menuNavigationItemRenderer: { navigationEndpoint: { playlistEditorEndpoint: { playlistId } } } }];
  const page = readPlaylists({ items: [card("LM", []), card("PL1", edit("PL1")), card("PL2", [])], continuations: [{ nextContinuationData: { continuation: "t" } }] });
  assert.deepEqual(page, { playlists: [{ id: "PL1", title: "PL1" }], more: "t" });
});

test("the header of an artist page gives its artist", () => {
  const header = { title: { runs: [{ text: "Some Name" }] }, subscriptionButton: { subscribeButtonRenderer: { channelId: "UC1" } } };
  assert.deepEqual(artistOfHeader(header), [{ id: "UC1", name: "Some Name" }]);
  assert.deepEqual(artistOfHeader({ title: header.title }), []);
});
