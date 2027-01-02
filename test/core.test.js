import assert from "node:assert/strict";
import { test } from "node:test";
import { judge } from "../core/judge.js";
import { NAME } from "../core/name.js";
import { downloads } from "../lists.js";
import { DAY_MS, mergeLists, readList, refreshLists } from "../core/lists.js";
import { settled, spaced } from "../core/settle.js";
import { backupStore } from "../core/backups.js";
import { movesFor, putBack, removeTracks, review } from "../core/playlist.js";

const BOT = { id: "bot", name: "Bot" };
const SCORED = { id: "scored", name: "Scored" };
const HUMAN = { id: "human", name: "Human" };
const index = new Map([
  ["bot", { name: "Bot", confirmed: true }],
  ["scored", { name: "Scored", confirmed: false }],
]);
const settings = { useUnconfirmed: true, allowed: {} };

test("judge: all, some or no artists on a list", () => {
  assert.equal(judge([BOT], index, settings).verdict, "listed");
  assert.equal(judge([BOT, HUMAN], index, settings).verdict, "mixed");
  assert.equal(judge([HUMAN], index, settings), null);
  assert.equal(judge([], index, settings), null);
});

test("judge: settings can leave out scored entries and allowed artists", () => {
  assert.equal(judge([SCORED], index, { ...settings, useUnconfirmed: false }), null);
  assert.equal(judge([BOT], index, { ...settings, allowed: { bot: "Bot" } }), null);
});

test("review ticks only what is sure", () => {
  const tracks = [[BOT], [SCORED], [BOT, HUMAN], [HUMAN]].map((artists, at) => ({ entry: `e${at}`, id: `v${at}`, title: "", artists }));
  assert.deepEqual(review({ tracks }, index, settings).map(({ track, doubt }) => [track.entry, !doubt]), [["e0", true], ["e1", false], ["e2", false]]);
});

const list = { name: "One", url: "https://one", read: (text) => JSON.parse(text) };
const idOf = (at) => `UC${String(at).padStart(22, "0")}`;
const artists = (size) => JSON.stringify(Array.from({ length: size }, (_, at) => [idOf(at), `N${at}`, at === 0]));
const memory = (start = {}) => {
  const data = { ...start };
  return { data, get: async (keys) => Object.fromEntries(keys.map((key) => [key, data[key]])), set: async (more) => void Object.assign(data, more) };
};
const answer = (text, status = 200) => async () => ({ ok: status === 200, status, text: async () => text });

test("lists: keeps valid IDs and refuses a list that is too small", () => {
  const entries = readList(artists(1000).replace("]]", '],["bad","x",true],[null,null,true]]'), list);
  assert.equal(Object.keys(entries).length, 1000);
  assert.deepEqual([entries[idOf(0)], entries[idOf(1)]], [["N0", 1], ["N1", 0]]);
  assert.throws(() => readList(artists(3), list), /only 3/);
  assert.throws(() => readList("<html>", list));
});

test("lists: a confirmed entry wins, and a correction removes an entry", () => {
  const stored = [{ a: ["", 1], b: ["Human", 1] }, { a: ["Name", 0] }];
  assert.deepEqual([...mergeLists(stored, undefined, { b: ["wrong", 1] })], [["a", { name: "Name", confirmed: true }]]);
  assert.equal(mergeLists(stored, undefined, undefined).size, 0, "without the corrections, a human artist could be blocked");
});

test("lists: our own correction removes an entry from each list", () => {
  const stored = [{ a: ["Rust", 1], b: ["Human", 1] }];
  const index = mergeLists(stored, { c: ["Human", 0] }, { z: ["wrong", 1] }, [{ b: ["Human", 1] }], { b: ["", 1] });
  assert.deepEqual([...index.keys()], ["a"]);
  assert.equal(mergeLists(stored, undefined, undefined, [], { b: ["", 1] }).size, 0, "our corrections do not replace those of Ammit");
});

test("lists: one more ID counts only for a name that is on a main list", () => {
  const index = mergeLists([{ a: ["Rust", 1] }, { e: ["Rust", 0] }], { b: ["RUST", 0], c: ["Weak", 0], d: ["Rust", 0] }, { d: ["human", 1] });
  assert.deepEqual([...index.keys()], ["a", "e", "b"]);
  assert.equal(index.get("b").confirmed, true);
});

test("lists: an added list only adds, and its names also count for one more ID", () => {
  const index = mergeLists([{ a: ["Rust", 0] }], { b: ["Rust", 0], c: ["Iron", 0] }, { z: ["human", 1] }, [{ b: ["Rust", 0], d: ["Iron", 1], z: ["x", 1] }]);
  assert.deepEqual([...index].map(([id, { confirmed }]) => [id, confirmed]), [["a", false], ["b", false], ["d", true], ["c", true]]);
});

test("lists: a copy that is much smaller than the last one is refused", async () => {
  const bounded = { ...list, mostGrowth: 2 };
  const storage = memory();
  await refreshLists([bounded], storage, answer(artists(3000)), DAY_MS);
  await refreshLists([bounded], storage, answer(artists(1000)), 2 * DAY_MS);
  assert.equal(Object.keys(storage.data["list:One"].entries).length, 3000);
  assert.match(storage.data["problem:One"].text, /size changed/);
  await refreshLists([bounded], storage, answer(artists(7000)), 3 * DAY_MS);
  assert.equal(Object.keys(storage.data["list:One"].entries).length, 3000);
  await refreshLists([bounded], storage, answer(artists(7000)), 9 * DAY_MS);
  assert.equal(Object.keys(storage.data["list:One"].entries).length, 7000);
});

test("lists: a failed download keeps the old copy, records the problem and waits", async () => {
  const storage = memory({ "list:One": { when: 0, entries: { [idOf(1)]: ["Old", 1] } } });
  const never = () => assert.fail("downloaded too early");
  await refreshLists([list], storage, answer("", 500), DAY_MS);
  assert.equal(storage.data["list:One"].entries[idOf(1)][0], "Old");
  assert.match(storage.data["problem:One"].text, /One.*500/);
  await refreshLists([list], storage, never, DAY_MS + 1);
  await refreshLists([list], storage, answer(artists(1000)), 2 * DAY_MS);
  assert.equal(storage.data["list:One"].entries[idOf(1)][0], "N1");
  assert.equal(storage.data["problem:One"], null);
  await refreshLists([list], storage, never, 2 * DAY_MS + 1);
});

test("lists: reads the form of each source", () => {
  const read = Object.fromEntries(downloads.map((one) => [one.name, one.read]));
  const id = "3h9rLaviiFj1TeEhdIRpP5";
  assert.deepEqual(read[NAME](JSON.stringify({ entries: [{ id, name: "A", confirmed: true }] })), [[id, "A", true]]);
  assert.deepEqual(read.Ammit(JSON.stringify({ artists: [{ name: "A", channelId: "UC1", spotifyId: id, confidence: "confirmed" }] })), [["UC1", "A", true], [id, "A", true]]);
  assert.deepEqual(read.CennoxX(`artist,id\r\n"Rust, ""B""",${id}\r\nBriClintTomaHouseGroov,${id}\r\n`), [[id, 'Rust, "B"', false], [id, "BriClintTomaHouseGroov", false]]);
  assert.equal(read["Ammit corrections"](JSON.stringify({ drop: { [`sp:${id}`]: "a human" } }))[0][0], id);
  const own = downloads.find(({ name }) => name === `${NAME} corrections`);
  assert.deepEqual(readList(JSON.stringify({ removed: [], corrected: [id] }), own), { [id]: ["", 1] });
  assert.deepEqual(readList(JSON.stringify({ removed: [], corrected: [] }), own), {});
});

// Acts like the playlist service: each entry has its own ID, and a new entry goes to the end.
function fakePlaylist(ids) {
  let made = 0;
  let clock = 0;
  const entryFor = (id) => ({ entry: `s${++made}`, id, artists: [] });
  const state = { tracks: ids.map(entryFor), owned: true, refuse: new Set(), adds: 0 };
  const actions = {
    tracks: (_, more = 0) => ({ owned: state.owned, title: "Mix", tracks: structuredClone(state.tracks.slice(more, more + 100)), more: more + 100 < state.tracks.length ? more + 100 : undefined }),
    remove: (_, tracks) => void (state.tracks = state.tracks.filter((track) => !tracks.some(({ entry }) => entry === track.entry))),
    add: (_, wanted) => {
      if (wanted.some((id) => state.refuse.has(id))) throw Object.assign(new Error("refused"), { refused: true });
      state.adds++;
      const added = wanted.map(entryFor);
      state.tracks.push(...added);
      return added.map(({ entry }) => entry);
    },
    move: (_, moves) => {
      for (const { entry, before } of moves) {
        const [track] = state.tracks.splice(state.tracks.findIndex((one) => one.entry === entry), 1);
        state.tracks.splice(before ? state.tracks.findIndex((one) => one.entry === before) : state.tracks.length, 0, track);
      }
    },
  };
  // breaks: call name to "before" or "after". "after" means that the change is done, but the reply is lost.
  const breaks = {};
  const call = async (name, ...args) => {
    if (breaks[name] === "before") throw new Error("no connection");
    const value = actions[name](...args);
    if (breaks[name] === "after") throw new Error("reply lost");
    return value;
  };
  const saved = new Map();
  const store = {
    all: async () => structuredClone([...saved.values()]),
    save: async (backup) => void saved.set(backup.key, structuredClone(backup)),
    drop: async (key) => void saved.delete(key),
  };
  const remove = async (...at) => {
    const key = `${++clock}-p`;
    await removeTracks(call, store, "p", new Set(at.map((one) => state.tracks[one].entry)), clock);
    return key;
  };
  return { state, call, store, saved, breaks, remove, back: (key) => putBack(call, store, key), ids: () => state.tracks.map((track) => track.id).join("") };
}

test("remove takes one copy, and put back restores the order", async () => {
  const list = fakePlaylist([..."abcabd"]);
  const key = await list.remove(0, 2, 4, 5);
  assert.equal(list.ids(), "ba");
  assert.deepEqual(await list.back(key), { restored: 4, lost: 0 });
  assert.equal(list.ids(), "abcabd");
  assert.equal(list.saved.size, 0);
  await assert.rejects(list.back(key), /already done/);
});

test("a long playlist needs more than one page and group", async () => {
  const ids = Array.from({ length: 260 }, (_, at) => String.fromCharCode(256 + at));
  const list = fakePlaylist(ids);
  await list.back(await list.remove(...ids.keys()));
  assert.equal(list.ids(), ids.join(""));
});

test("a removal that fails completely leaves no undo", async () => {
  const list = fakePlaylist([..."ab"]);
  list.breaks.remove = "before";
  await assert.rejects(list.remove(0));
  assert.equal(list.saved.size, 0);
});

test("a removal that stops in the middle keeps an undo for what is gone", async () => {
  const list = fakePlaylist([..."ab"]);
  list.breaks.remove = "after";
  await assert.rejects(list.remove(0));
  assert.equal(list.ids(), "b");
  assert.deepEqual(await list.back("1-p"), { restored: 1, lost: 0 });
  assert.equal(list.ids(), "ab");
});

test("a backup that cannot be saved stops the removal", async () => {
  const list = fakePlaylist([..."ab"]);
  list.store.save = async () => { throw new Error("full"); };
  await assert.rejects(list.remove(0), /full/);
  assert.equal(list.ids(), "ab");
});

test("a playlist of another person is never changed", async () => {
  const list = fakePlaylist([..."ab"]);
  list.state.owned = false;
  await assert.rejects(list.remove(0), /own/);
  assert.equal(list.ids(), "ab");
});

test("put back continues after a refused song, and keeps the undo for it", async () => {
  const list = fakePlaylist([..."abcd"]);
  const key = await list.remove(0, 1, 3);
  list.state.refuse.add("b");
  assert.deepEqual(await list.back(key), { restored: 2, lost: 1 });
  assert.equal(list.ids(), "acd");
  list.state.refuse.clear();
  assert.deepEqual(await list.back(key), { restored: 1, lost: 0 });
  assert.equal(list.ids(), "abcd");
});

for (const [name, when] of [["move", "before"], ["move", "after"], ["add", "before"], ["add", "after"]]) {
  test(`put back again after "${name}" fails ${when} the change gives no extra songs`, async () => {
    const list = fakePlaylist([..."abcda"]);
    const key = await list.remove(0, 1, 4);
    list.breaks[name] = when;
    await assert.rejects(list.back(key));
    delete list.breaks[name];
    await list.back(key);
    assert.equal(list.ids(), "abcda");
  });
}

test("a lost connection does not start one call for each song", async () => {
  const list = fakePlaylist([..."abcd"]);
  const key = await list.remove(0, 1, 2);
  list.breaks.add = "after";
  await assert.rejects(list.back(key));
  assert.equal(list.state.adds, 1);
});

test("two undos give the first order, in any sequence", async () => {
  for (const newestFirst of [true, false]) {
    const list = fakePlaylist([..."abc"]);
    const keys = [await list.remove(0), await list.remove(0)];
    for (const key of newestFirst ? keys.reverse() : keys) await list.back(key);
    assert.equal(list.ids(), "abc");
  }
});

test("two undos that failed never claim the same song", async () => {
  const list = fakePlaylist([..."aabc"]);
  const first = await list.remove(0);
  const second = await list.remove(0, 1);
  list.breaks.add = "before";
  await assert.rejects(list.back(second));
  delete list.breaks.add;
  list.breaks.move = "before";
  await assert.rejects(list.back(first));
  delete list.breaks.move;
  await list.back(second);
  await list.back(first);
  assert.equal(list.ids(), "aabc");
});

test("a read waits until the last change of that playlist is old enough", async () => {
  const log = [];
  const call = settled(async (name, id) => void log.push([name, id, Date.now()]), 50);
  await call("remove", "p");
  await Promise.all([call("tracks", "other"), call("tracks", "p")]);
  const at = (name, id) => log.find((one) => one[0] === name && one[1] === id)[2];
  assert.ok(at("tracks", "p") - at("remove", "p") >= 49);
  assert.ok(at("tracks", "other") - at("remove", "p") < 40);
});

test("songs that the user added later stay", async () => {
  const list = fakePlaylist([..."abc"]);
  const key = await list.remove(1);
  await list.call("add", "p", ["x"]);
  await list.back(key);
  assert.equal(list.ids(), "abcx");
});

test("movesFor ignores entries that are not present", () => {
  assert.deepEqual(movesFor([{ entry: "1", gone: true }, { entry: "2" }, { entry: "3" }], new Set(["1", "3"])), [{ entry: "1", before: "3" }]);
});

test("spaced calls wait after the one before, also after a failure", async () => {
  const at = [];
  const call = spaced(async (fail) => {
    at.push(Date.now());
    if (fail) throw new Error("no");
  }, 50);
  await Promise.all([assert.rejects(call(true)), call(), call()]);
  assert.ok(at[1] - at[0] >= 49 && at[2] - at[1] >= 49);
});

test("undo copies: each site sees its own, and old ones go away", async () => {
  const data = {};
  const area = {
    get: async () => structuredClone(data),
    set: async (more) => void Object.assign(data, more),
    remove: async (key) => void delete data[key],
  };
  let now = 0;
  const short = backupStore(area, { id: "short", cleaner: { undoDays: 5 } }, () => now);
  const long = backupStore(area, { id: "long", cleaner: {} }, () => now);
  await short.save({ key: "1", when: 0 });
  await long.save({ key: "2", when: 0 });
  assert.deepEqual((await short.all()).map((copy) => copy.key), ["1"]);
  now = 5 * DAY_MS + 1;
  assert.deepEqual(await short.all(), []);
  assert.deepEqual(Object.keys(data), ["backup:2"]);
  await long.clear();
  assert.deepEqual(data, {});
});
