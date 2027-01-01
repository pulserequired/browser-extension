import assert from "node:assert/strict";
import { test } from "node:test";
import { putBack, readPlaylist, removeTracks, review } from "../core/playlist.js";
import { makeAccount } from "../sites/spotify/account.js";
import { artistsOf, linksOf, mayHide } from "../sites/spotify/data.js";
import { fakeSpotify } from "./fake-spotify.js";

const ID = "3h9rLaviiFj1TeEhdIRpP5";
const OTHER = "0gxyHStUsqpMadRV0Di1Qt";
const node = (...links) => ({ querySelectorAll: () => links.map(([href, textContent]) => ({ textContent, getAttribute: () => href })) });

test("takes each artist once and ignores other links", () => {
  const lines = linksOf(node([`/artist/${ID}`, ""], [`/intl-de/artist/${ID}`, " Breaking  Rust "], [`/artist/${OTHER}`, "Rick"], [`/artist/${OTHER}/discography/all`, "All"]));
  assert.deepEqual(artistsOf(lines), [{ id: ID, name: "Breaking Rust" }, { id: OTHER, name: "Rick" }]);
  assert.deepEqual(artistsOf(linksOf(node())), []);
});

test("keeps the rows of a playlist and of the artist's own page", () => {
  const artists = [{ id: ID }];
  assert.equal(mayHide("/search/rust", artists), true);
  assert.equal(mayHide("/", artists), true);
  assert.equal(mayHide(`/artist/${OTHER}`, artists), true);
  assert.equal(mayHide(`/intl-de/artist/${ID}`, artists), false);
  assert.equal(mayHide("/playlist/1", artists), false);
  assert.equal(mayHide("/collection/tracks", artists), false);
});

const CLIENT = "0123456789abcdef0123456789abcdef";
const memory = () => {
  const data = {};
  return { data, get: async (key) => ({ [key]: data[key] }), set: async (more) => void Object.assign(data, structuredClone(more)), remove: async (key) => void delete data[key] };
};
async function connected(...songs) {
  const server = fakeSpotify(songs);
  const local = memory();
  const session = memory();
  const waits = [];
  const account = makeAccount({ local, session, redirect: "https://x.chromiumapp.org/", authorize: async (url) => server.authorize(url), download: server.fetch, pause: async (ms) => void waits.push(ms) });
  await account.signIn(CLIENT);
  const call = (name, ...args) => account[name](...args);
  const saved = new Map();
  const store = { all: async () => structuredClone([...saved.values()]), save: async (one) => void saved.set(one.key, structuredClone(one)), drop: async (key) => void saved.delete(key) };
  const remove = async (...ids) => {
    const { tracks } = await readPlaylist(call, "p");
    const when = saved.size + 1;
    await removeTracks(call, store, "p", new Set(tracks.filter((track) => ids.includes(track.id)).map((track) => track.entry)), when);
    return `${when}-p`;
  };
  return { server, account, call, store, saved, local, session, waits, remove, back: (key) => putBack(call, store, key) };
}

test("signs in, and finds only the user's own playlists", async () => {
  const { account, local, session } = await connected("a");
  assert.deepEqual(await account.playlists(), [{ id: "p", title: "Mix", link: "https://open.spotify.com/playlist/p" }]);
  assert.equal((await account.tracks("p")).tracks[0].link, "https://open.spotify.com/track/a");
  assert.equal((await account.state()).ready, true);
  assert.deepEqual(local.data.spotify, { clientId: CLIENT }, "no token goes to local storage");
  await account.signOut();
  assert.deepEqual([local.data, session.data], [{}, {}]);
  await assert.rejects(account.playlists(), /sign in/);
});

test("refuses a wrong Client ID and an answer to another sign-in", async () => {
  const make = (authorize) => makeAccount({ local: memory(), session: memory(), redirect: "https://x/", authorize });
  await assert.rejects(make().signIn("abc"), /32 characters/);
  await assert.rejects(make(async () => "https://x/?code=1&state=other").signIn(CLIENT), /old/);
  await assert.rejects(make(async () => { throw new Error("closed"); }).signIn(CLIENT), /did not finish/);
});

test("requests at the same time share one token renewal", async () => {
  const { account, session, server } = await connected("a");
  session.data["spotify-session"].expires = 0;
  await Promise.all([account.playlists(), account.tracks("p"), account.tracks("p")]);
  assert.equal(server.renewals, 1);
});

test("renews a token that Spotify refuses, and waits when Spotify is busy", async () => {
  const { account, server, waits } = await connected("a");
  server.answerNext(401, 429);
  assert.equal((await account.playlists()).length, 1);
  assert.deepEqual(waits, [2000]);
});

test("a sign-in that Spotify ends drops the tokens and keeps the Client ID", async () => {
  const { account, local, session, server } = await connected("a");
  server.answerNext(401, 401);
  await assert.rejects(account.playlists(), /ended the sign-in/);
  assert.deepEqual([local.data.spotify, session.data], [{ clientId: CLIENT }, {}]);
});

test("each list of songs waits, so playlists and pages do not come as a flood", async () => {
  const { call, waits } = await connected(..."a".repeat(150));
  await readPlaylist(call, "p");
  assert.deepEqual(waits, [500, 500]);
});

test("a change that fails with a server error is not sent again", async () => {
  const { account, server } = await connected("a");
  server.answerNext(500);
  await assert.rejects(account.insert("p", ["b"], 0), /500/);
  assert.equal(server.songs.join(""), "a");
});

test("all copies of a song are one match, and leave together", async () => {
  const { call, server, remove, back } = await connected(..."xabxcx");
  const matches = review(await readPlaylist(call, "p"), new Map([["x-artist", { name: "X", confirmed: true }]]), { allowed: {} });
  assert.deepEqual(matches.map(({ copies }) => copies), [3]);
  const key = await remove("x");
  assert.equal(server.songs.join(""), "abc");
  assert.deepEqual(await back(key), { restored: 3, lost: 0 });
  assert.equal(server.songs.join(""), "xabxcx");
});

test("puts a long playlist back in its order", async () => {
  const songs = Array.from({ length: 260 }, (_, at) => String.fromCharCode(256 + at));
  const { server, remove, back } = await connected(...songs);
  await back(await remove(...songs.filter((_, at) => at % 5)));
  assert.equal(server.songs.join(""), songs.join(""));
  await back(await remove(...songs));
  assert.equal(server.songs.join(""), songs.join(""));
});

test("songs that the user added or moved stay, and two undos work in any sequence", async () => {
  for (const newestFirst of [true, false]) {
    const { server, remove, back } = await connected(..."abcd");
    const keys = [await remove("b"), await remove("d")];
    server.songs.unshift("n");
    for (const key of newestFirst ? keys.reverse() : keys) await back(key);
    assert.equal(server.songs.join(""), "nabcd");
  }
});

test("a refused song keeps its undo, and a lost reply adds no song two times", async () => {
  const { server, saved, remove, back } = await connected(..."abcd");
  const key = await remove("b", "c");
  server.refuse.add("c");
  assert.deepEqual(await back(key), { restored: 1, lost: 1 });
  assert.equal(server.songs.join(""), "abd");
  server.refuse.clear();
  server.loseNextReply = true;
  await assert.rejects(back(key), /reach/);
  await back(key);
  assert.equal(server.songs.join(""), "abcd");
  assert.equal(saved.size, 0);
});
