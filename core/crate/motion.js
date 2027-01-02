// The places and the motion of the crates and the records, with no picture: the scene and the test use the same ones.
// `time` is the story time. Lengths are in centimetres.
import { Vector3 } from "three";
import { RECORDS } from "./records.js";

// The story times. A whole number is the moment when the words of that part are in the middle of their place.
export const PARTS = { start: 0, mark: 1, skip: 2, remove: 3, putBack: 4 };

export const SLEEVE = 31.4;
export const SLEEVE_THICK = 0.4;
export const INNER = { width: 34, depth: 26, height: 17 };
export const BOARD = 1.2;
export const SLAT = 4.8;
export const SLAT_GAP = 1.9;
export const POST = 1.8;
export const WALL = SLAT * 3 + SLAT_GAP * 2;
export const PITCH = 1.9;
export const LEAN = 0.25;
// The sleeve is wider than the space between two corner posts, so it leans on their tops, not in them.
// This is the distance from a wall to the bottom edge of such a sleeve.
export const REST = POST + (WALL - BOARD) * Math.tan(LEAN) + SLEEVE_THICK / 2 / Math.cos(LEAN);
// High enough for the bottom edge of a lifted record to go over the tabs of the records that stay.
export const LIFT = 35;
// The share of its way at which a lifted record is at that height.
const RISEN = 0.4;
export const UNDO_AT = new Vector3(-50, 0, -17);
export const TAB = { width: 5.4, height: 3.2, thick: 0.12 };
export const listed = RECORDS.flatMap((record, at) => (record.listed ? [at] : []));
const BROWSED = RECORDS.length - 1;
const RETURNED = listed[1];

export const clamp = (value) => Math.min(1, Math.max(0, value));
export const ease = (value) => value * value * (3 - 2 * value);
// As `ease`, but the speed also starts and stops with no step. The camera and the picture frame use it.
export const glide = (value) => value * value * value * (value * (value * 6 - 15) + 10);
export const mix = (from, to, amount) => from + (to - from) * amount;
export const span = (from, to, time) => clamp((time - from) / (to - from));
export const spring = (value) => 1 + 2.4 * (value - 1) ** 3 + 1.4 * (value - 1) ** 2;

// The story times of each motion. `long` is the time of one record, `gap` the time between two records.
export const CUES = {
  fill: { from: 0, to: 0.7 },
  tabs: { from: 0.38, long: 0.3, gap: 0.09 },
  browse: { from: 1.18, to: 1.98 },
  settle: { from: 2.02, long: 0.22, gap: 0.028 },
  room: { from: 1.88, to: 2.42 },
  undoCrate: { from: 2.3, to: 2.5 },
  lift: { from: 2.5, long: 0.34, gap: 0.04 },
  putBack: { from: 3.22, to: 3.9 },
};

// The Undo crate is not in the picture before the part that removes songs. Then it comes down to the floor:
// 0 is the start of its way, 1 is its place. It is fast at first and slow at the end.
export const undoDown = (time) => 1 - (1 - span(CUES.undoCrate.from, CUES.undoCrate.to, time)) ** 3;
export const UNDO_DROP = 12;
export const SMALLEST = 0.001;
// The share of the place of the Undo crate that the picture holds. The picture makes room before the crate grows.
export const undoRoom = (time) => glide(span(CUES.room.from, CUES.room.to, time));

// How far the tab of a listed record is out of its sleeve.
export const tabOut = (order, time) => spring(span(CUES.tabs.from + order * CUES.tabs.gap, CUES.tabs.from + CUES.tabs.long + order * CUES.tabs.gap, time));

// How far a record is turned to the front of the crate. A listed record turns fast, with no stop: that is the skip.
const turnShare = RECORDS.slice(0, BROWSED).map(({ listed: fast }) => (fast ? 0.35 : 1));
const turnTotal = turnShare.reduce((sum, share) => sum + share, 0);
function turned(at, time) {
  if (at >= BROWSED) return 0;
  const before = turnShare.slice(0, at).reduce((sum, share) => sum + share, 0);
  const whole = CUES.browse.to - CUES.browse.from;
  const forward = span(CUES.browse.from + (whole * before) / turnTotal, CUES.browse.from + (whole * (before + turnShare[at])) / turnTotal, time);
  const start = CUES.settle.from + (BROWSED - at) * CUES.settle.gap;
  const back = span(start, start + CUES.settle.long, time);
  return (RECORDS[at].listed ? forward : ease(forward)) * (1 - ease(back));
}

// How far a listed record is on its way to the Undo crate: 0 in the playlist crate, 1 in the Undo crate.
function removed(at, time) {
  const order = listed.indexOf(at);
  if (order < 0) return 0;
  // The rear record goes first. The places of the two records across the depth then never cross.
  const start = CUES.lift.from + (listed.length - 1 - order) * CUES.lift.gap;
  const out = span(start, start + CUES.lift.long, time);
  return at === RETURNED ? out - span(CUES.putBack.from, CUES.putBack.to, time) : out;
}

// The range of the small random offset of each record: across the crate, and its roll.
export const LOOSE = { x: 1.1, roll: 0.024 };

// Each board of a crate: width, height, depth, then the place of its middle.
export function crateBoards() {
  const outerWidth = INNER.width + BOARD * 2;
  const farX = INNER.width / 2 + BOARD / 2;
  const farZ = INNER.depth / 2 + BOARD / 2;
  const boards = [];
  for (let row = 0; row < 3; row++) {
    const y = SLAT / 2 + row * (SLAT + SLAT_GAP);
    for (const way of [-1, 1]) boards.push([outerWidth, SLAT, BOARD, 0, y, way * farZ], [BOARD, SLAT, INNER.depth, way * farX, y, 0]);
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) boards.push([POST, WALL, POST, x * (INNER.width - POST) / 2, WALL / 2, z * (INNER.depth - POST) / 2]);
  const plank = (INNER.depth - 4) / 5;
  for (let row = 0; row < 5; row++) boards.push([INNER.width, BOARD, plank, 0, BOARD / 2, -INNER.depth / 2 + plank / 2 + row * (plank + 1)]);
  return boards;
}

// The place of the tab of a listed record in its sleeve.
export const tabAt = (at) => ({ x: -SLEEVE / 2 + 4.2 + listed.indexOf(at) * 5.6, y: SLEEVE - 0.2 });

// The share of its place that each record keeps in the playlist crate. The place of a record that left closes.
export const present = (at, time) => 1 - ease(span(RISEN, 0.8, removed(at, time)));
const backWall = -INNER.depth / 2 + REST;
export const frontWall = INNER.depth / 2 - REST;

// Where record `at` is. `loose` is its small own offset, `shares` is `present` of each record.
export function pose(at, time, loose, shares) {
  const behind = shares.slice(at + 1).reduce((sum, share) => sum + share, 0);
  const inFront = shares.slice(0, at).reduce((sum, share) => sum + share, 0);
  const turn = turned(at, time);
  const homeZ = mix(backWall + behind * PITCH, frontWall - inFront * PITCH, turn);
  const homeLean = mix(-LEAN, LEAN, turn);
  const out = removed(at, time);
  // The record slides up in the plane of its lean, so it stays between its neighbours. It changes its plane
  // only above them.
  const height = LIFT * (ease(span(0, RISEN, out)) - ease(span(1 - RISEN, 1, out)));
  const across = glide(span(0.2, 0.8, out));
  const deeper = glide(span(RISEN, 1 - RISEN, out));
  const order = listed.indexOf(at);
  const undoZ = UNDO_AT.z + backWall + (listed.length - 1 - order) * PITCH;
  return {
    position: [mix(loose.x, UNDO_AT.x + loose.x, across), BOARD + height, mix(homeZ, undoZ, deeper) - height * Math.tan(LEAN)],
    // A turn about the upright axis would put the corners into the next record, so the record only rolls.
    rotation: [homeLean, 0, loose.roll + Math.sin(across * Math.PI) * 0.05],
  };
}
