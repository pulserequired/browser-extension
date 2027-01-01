import assert from "node:assert/strict";
import { test } from "node:test";
import { onReady, onTrack, tellMode } from "../core/calls.js";
import { isSponsored } from "../core/dom.js";
import { startPage } from "../core/page.js";

const SETTLE_MS = 20;
const settle = () => new Promise((done) => setTimeout(done, SETTLE_MS));

globalThis.document = Object.assign(new EventTarget(), { querySelectorAll: () => [] });
globalThis.location = { href: "https://site/" };
globalThis.MutationObserver = class {
  observe() {}
};

test("the page script reads the player only while skip is on", async () => {
  const asked = [];
  const tracks = [];
  let ready = 0;
  let look;
  let read = 0;
  onReady(() => ready++);
  onTrack((track) => tracks.push(track.id));
  startPage({
    rows: "row",
    dataOf: () => undefined,
    player: {
      watch: (changed) => (look = changed),
      currentId: () => (read++, "song"),
      isPlaying: () => true,
      artists: async (id) => (asked.push(id), [{ id: "a", name: "A" }]),
    },
  });
  assert.equal(ready, 1);
  assert.equal(look, undefined, "no player watch before the content script gives a mode");
  tellMode({ skip: false });
  assert.deepEqual([look, read, asked], [undefined, 0, []]);
  tellMode({ skip: true });
  await settle();
  assert.deepEqual([asked, tracks], [["song"], ["song"]]);
  tellMode({ skip: false });
  look();
  await settle();
  assert.deepEqual(asked, ["song"]);
});

test("a paid card is known by its label, not by a title that holds the word", () => {
  const row = (...texts) => ({ querySelectorAll: () => texts.map((textContent) => ({ textContent, childElementCount: 0 })) });
  assert.equal(isSponsored(row("Song", " Sponsored ")), true);
  assert.equal(isSponsored(row("Sponsored by nobody", "Bot")), false);
});
