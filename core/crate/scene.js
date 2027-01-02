// The record crate of the home page. `draw(time)` puts each record and the camera in the place for that point of
// the story, so the scroll can run it forward and back. Lengths are in centimetres.
import { BoxGeometry, CanvasTexture, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, PlaneGeometry, RepeatWrapping, Scene, ShadowMaterial, SRGBColorSpace, Vector3, WebGLRenderer } from "three";
import { backArt, seeded, sleeveArt, tabArt, tapeArt, woodArt } from "./art.js";
import { RECORDS } from "./records.js";

// The story times. A whole number is the moment when the words of that part are in the middle of their place.
export const PARTS = { start: 0, mark: 1, skip: 2, remove: 3, putBack: 4 };

const SLEEVE = 31.4;
const SLEEVE_THICK = 0.4;
const INNER = { width: 34, depth: 26, height: 17 };
const BOARD = 1.2;
const SLAT = 4.8;
const SLAT_GAP = 1.9;
const POST = 1.8;
const PITCH = 1.9;
const LEAN = 0.25;
// A sleeve that leans on the top of a wall has its bottom edge this far from the wall.
const REST = INNER.height * Math.tan(LEAN) + SLEEVE_THICK;
const LIFT = 24;
const UNDO_AT = new Vector3(-50, 0, -17);
const TAB = { width: 5.4, height: 3.2, thick: 0.12 };
const WALL = SLAT * 3 + SLAT_GAP * 2;
const NEAR = 10;
const FAR = 600;
// The share of the picture that stays empty on each side of the scene.
const MARGIN = 0.05;
const KEY_LIGHT = { from: new Vector3(-42, 112, 46), to: new Vector3(-16, 8, -8) };
const SHADOW_WAY = KEY_LIGHT.to.clone().sub(KEY_LIGHT.from);
const ART_SEED = 412;
const PAPER = new Color(0xefe5d0);

const listed = RECORDS.flatMap((record, at) => (record.listed ? [at] : []));
const BROWSED = RECORDS.length - 1;
const RETURNED = listed[1];

const clamp = (value) => Math.min(1, Math.max(0, value));
const ease = (value) => value * value * (3 - 2 * value);
// As `ease`, but the speed also starts and stops with no step. The camera and the picture frame use it.
const glide = (value) => value * value * value * (value * (value * 6 - 15) + 10);
const mix = (from, to, amount) => from + (to - from) * amount;
const span = (from, to, time) => clamp((time - from) / (to - from));
const spring = (value) => 1 + 2.4 * (value - 1) ** 3 + 1.4 * (value - 1) ** 2;

// The camera of each part: where it is, and the point that it looks at. It moves on a curve through them.
const VIEWS = [
  { eye: [58, 56, 98], look: [0, 14.5, 0] },
  { eye: [36, 96, 88], look: [0, 16, -1] },
  { eye: [10, 100, 96], look: [0, 15, 2] },
  { eye: [50, 134, 182], look: [-21, 10, -6] },
  { eye: [64, 112, 176], look: [-21, 10, -6] },
];
const EYES = VIEWS.map(({ eye }) => new Vector3().fromArray(eye));
const LOOKS = VIEWS.map(({ look }) => new Vector3().fromArray(look));

// The story times of each motion. `long` is the time of one record, `gap` the time between two records.
const CUES = {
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
const undoDown = (time) => 1 - (1 - span(CUES.undoCrate.from, CUES.undoCrate.to, time)) ** 3;
const UNDO_DROP = 12;
const SMALLEST = 0.001;
// The share of the place of the Undo crate that the picture holds. The picture makes room before the crate grows.
const undoRoom = (time) => glide(span(CUES.room.from, CUES.room.to, time));

// How far the tab of a listed record is out of its sleeve.
const tabOut = (order, time) => spring(span(CUES.tabs.from + order * CUES.tabs.gap, CUES.tabs.from + CUES.tabs.long + order * CUES.tabs.gap, time));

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
  const start = CUES.lift.from + order * CUES.lift.gap;
  const out = span(start, start + CUES.lift.long, time);
  return at === RETURNED ? out - span(CUES.putBack.from, CUES.putBack.to, time) : out;
}

// The point at `time` on a smooth curve through `points`, one point for each whole time.
function along(points, time, into) {
  const part = Math.min(points.length - 2, Math.floor(time));
  const t = time - part;
  const [a, b, c, d] = [part - 1, part, part + 1, part + 2].map((at) => points[Math.min(points.length - 1, Math.max(0, at))]);
  const curve = (p0, p1, p2, p3) => 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
  return into.set(curve(a.x, b.x, c.x, d.x), curve(a.y, b.y, c.y, d.y), curve(a.z, b.z, c.z, d.z));
}

// With `gpuOnly`, a browser that can only draw on the processor gets an error, and the page keeps its still pictures.
export function crateScene(canvas, { gpuOnly = false, covers } = {}) {
  const random = seeded(ART_SEED);
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance", failIfMajorPerformanceCaveat: gpuOnly });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const sharp = renderer.capabilities.getMaxAnisotropy();
  const texture = (art) => {
    const made = new CanvasTexture(art);
    made.colorSpace = SRGBColorSpace;
    made.anisotropy = sharp;
    return made;
  };

  const scene = new Scene();
  const camera = new PerspectiveCamera();
  scene.add(new HemisphereLight(0xfff3df, 0x38343a, 1.5));
  const key = new DirectionalLight(0xfff1dc, 3.1);
  key.position.copy(KEY_LIGHT.from);
  key.target.position.copy(KEY_LIGHT.to);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 5;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.06;
  Object.assign(key.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 20, far: 260 });
  const side = new DirectionalLight(0xffe1ef, 0.7);
  side.position.set(70, 40, 30);
  const rim = new DirectionalLight(0xffe4bd, 1.3);
  rim.position.set(-30, 60, -110);
  scene.add(key, key.target, side, rim);

  const floor = new Mesh(new PlaneGeometry(900, 900), new ShadowMaterial({ opacity: 0.46 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const wood = texture(woodArt(random));
  wood.wrapS = wood.wrapT = RepeatWrapping;
  function board(width, height, depth, x, y, z) {
    const grain = wood.clone();
    const long = Math.max(width, depth);
    grain.repeat.set(long / 44, Math.min(1, height / 22 + 0.12));
    grain.offset.set(random(), random());
    const tone = 0.86 + random() * 0.2;
    const made = new Mesh(new BoxGeometry(width, height, depth), new MeshStandardMaterial({ map: grain, roughness: 0.78, color: 0xffffff }));
    made.material.color.multiplyScalar(tone);
    made.position.set(x, y, z);
    made.castShadow = made.receiveShadow = true;
    return made;
  }
  function crate(word) {
    const made = new Group();
    const outerWidth = INNER.width + BOARD * 2;
    const farX = INNER.width / 2 + BOARD / 2;
    const farZ = INNER.depth / 2 + BOARD / 2;
    for (let row = 0; row < 3; row++) {
      const y = SLAT / 2 + row * (SLAT + SLAT_GAP);
      for (const way of [-1, 1]) made.add(board(outerWidth, SLAT, BOARD, 0, y, way * farZ), board(BOARD, SLAT, INNER.depth, way * farX, y, 0));
    }
    for (const x of [-1, 1]) for (const z of [-1, 1]) made.add(board(POST, WALL, POST, x * (INNER.width - POST) / 2, WALL / 2, z * (INNER.depth - POST) / 2));
    const plank = (INNER.depth - 4) / 5;
    for (let row = 0; row < 5; row++) made.add(board(INNER.width, BOARD, plank, 0, BOARD / 2, -INNER.depth / 2 + plank / 2 + row * (plank + 1)));
    const tape = new Mesh(new PlaneGeometry(15, 3.75), new MeshStandardMaterial({ map: texture(tapeArt(word, random)), transparent: true, roughness: 0.9 }));
    tape.position.set(-5.5, WALL - SLAT / 2 - 0.2, farZ + BOARD / 2 + 0.06);
    tape.rotation.z = -0.03;
    made.add(tape);
    return made;
  }
  const undo = crate("UNDO");
  undo.position.copy(UNDO_AT);
  scene.add(crate("PLAYLIST"), undo);

  const sleeveShape = new BoxGeometry(SLEEVE, SLEEVE, SLEEVE_THICK);
  sleeveShape.translate(0, SLEEVE / 2, 0);
  const tabShape = new BoxGeometry(TAB.width, TAB.height + 1, TAB.thick);
  tabShape.translate(0, TAB.height / 2 - 0.5, 0);
  const tabFace = new MeshStandardMaterial({ map: texture(tabArt()), roughness: 0.6 });
  const tabEdge = new MeshStandardMaterial({ color: 0xfff500, roughness: 0.6 });
  const backText = texture(backArt(random));
  const records = RECORDS.map((record, at) => {
    const spine = new MeshStandardMaterial({ color: record.spine, roughness: 0.85 });
    const front = new MeshStandardMaterial({ map: texture(sleeveArt(record, random, covers)), roughness: 0.72 });
    const back = new MeshStandardMaterial({ map: backText, roughness: 0.85 });
    back.color.set(record.spine).lerp(PAPER, 0.62);
    const body = new Mesh(sleeveShape, [spine, spine, spine, spine, front, back]);
    body.castShadow = body.receiveShadow = true;
    const whole = new Group();
    whole.add(body);
    const loose = { x: (random() - 0.5) * 1.1, roll: (random() - 0.5) * 0.024 };
    let tab = null;
    if (record.listed) {
      tab = new Mesh(tabShape, [tabEdge, tabEdge, tabEdge, tabEdge, tabFace, tabFace]);
      tab.position.set(-SLEEVE / 2 + 4.2 + listed.indexOf(at) * 5.6, SLEEVE - 0.2, 0);
      tab.castShadow = true;
      whole.add(tab);
    }
    scene.add(whole);
    return { whole, tab, loose, at };
  });

  // The share of its place that each record keeps in the playlist crate. The place of a record that left closes.
  const present = (at, time) => 1 - ease(span(0.3, 0.8, removed(at, time)));
  const backWall = -INNER.depth / 2 + REST;
  const frontWall = INNER.depth / 2 - REST;

  function place({ whole, tab, loose, at }, time, shares) {
    const behind = shares.slice(at + 1).reduce((sum, share) => sum + share, 0);
    const inFront = shares.slice(0, at).reduce((sum, share) => sum + share, 0);
    const turn = turned(at, time);
    const homeZ = mix(backWall + behind * PITCH, frontWall - inFront * PITCH, turn);
    const homeLean = mix(-LEAN, LEAN, turn);
    const out = removed(at, time);
    const up = ease(span(0, 0.44, out));
    const across = glide(span(0.18, 0.82, out));
    const down = ease(span(0.58, 1, out));
    const order = listed.indexOf(at);
    const undoZ = UNDO_AT.z + backWall + (listed.length - 1 - order) * PITCH;
    whole.position.set(mix(loose.x, UNDO_AT.x + loose.x, across), BOARD + LIFT * (up - down), mix(homeZ, undoZ, across));
    whole.rotation.set(homeLean * (1 - up) - LEAN * down, Math.sin(across * Math.PI) * -0.22, loose.roll + Math.sin(across * Math.PI) * 0.05);
    if (tab) tab.scale.y = Math.max(0.001, tabOut(order, time));
  }

  // The corners that the picture must hold for one crate: its boards, and the space that its records can be in.
  // The corners do not follow the records, so the picture frame moves only with the camera.
  const corners = (halfWidth, heights, halfDepth) => [-1, 1].flatMap((x) => heights.flatMap((y) => [-1, 1].map((z) => new Vector3(x * halfWidth, y, z * halfDepth))));
  const recordsTop = BOARD + SLEEVE + TAB.height;
  const recordsReach = frontWall + SLEEVE * Math.sin(LEAN);
  const crateCorners = [...corners(INNER.width / 2 + BOARD, [0, WALL], INNER.depth / 2 + BOARD), ...corners(SLEEVE / 2, [recordsTop], recordsReach)];
  // The corners of the space above a crate that a record goes through on its way to the other crate.
  const airCorners = corners(SLEEVE / 2, [recordsTop + LIFT], recordsReach);

  const eye = new Vector3();
  const look = new Vector3();
  const corner = new Vector3();
  const shadow = new Vector3();
  const seen = { left: 0, right: 0, top: 0, bottom: 0 };
  // Makes the picture wide enough for the corner in `corner` and for its shadow on the floor.
  function hold() {
    shadow.copy(corner).addScaledVector(SHADOW_WAY, corner.y / -SHADOW_WAY.y);
    for (const spot of [corner, shadow]) {
      spot.applyMatrix4(camera.matrixWorldInverse);
      const x = spot.x / -spot.z;
      const y = spot.y / -spot.z;
      seen.left = Math.min(seen.left, x);
      seen.right = Math.max(seen.right, x);
      seen.bottom = Math.min(seen.bottom, y);
      seen.top = Math.max(seen.top, y);
    }
  }
  function aim(time, shape) {
    camera.position.copy(along(EYES, time, eye));
    camera.lookAt(along(LOOKS, time, look));
    camera.updateMatrixWorld();

    seen.left = seen.bottom = Infinity;
    seen.right = seen.top = -Infinity;
    const room = undoRoom(time);
    for (const fixed of crateCorners) {
      corner.copy(fixed);
      hold();
      corner.copy(fixed).addScaledVector(UNDO_AT, room);
      hold();
    }
    for (const fixed of airCorners) {
      corner.copy(fixed).setY(mix(recordsTop, fixed.y, room));
      hold();
      corner.copy(fixed).setY(mix(recordsTop, fixed.y, room)).addScaledVector(UNDO_AT, room);
      hold();
    }
    // At the start the scene fills a square in the middle of the canvas, as the still picture under the canvas does.
    // Then it fills the whole canvas, so a tall or a wide canvas shows the scene larger.
    const needWide = (seen.right - seen.left) / 2 / (1 - 2 * MARGIN);
    const needHigh = (seen.top - seen.bottom) / 2 / (1 - 2 * MARGIN);
    const inSquare = Math.max(needWide, needHigh) * Math.max(1, shape);
    const inCanvas = Math.max(needWide, needHigh * shape);
    const wide = mix(inSquare, inCanvas, glide(span(CUES.fill.from, CUES.fill.to, time))) * NEAR;
    const high = wide / shape;
    const midX = ((seen.left + seen.right) / 2) * NEAR;
    const midY = ((seen.bottom + seen.top) / 2) * NEAR;
    camera.projectionMatrix.makePerspective(midX - wide, midX + wide, midY + high, midY - high, NEAR, FAR);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  let size = "";
  return {
    draw(time, width, height, pixelRatio) {
      const next = `${width}x${height}@${pixelRatio}`;
      if (next !== size) {
        size = next;
        renderer.setPixelRatio(pixelRatio);
        renderer.setSize(width, height, false);
      }
      const now = Math.min(PARTS.putBack, Math.max(PARTS.start, time));
      const shares = records.map(({ at }) => present(at, now));
      for (const record of records) place(record, now, shares);
      const down = undoDown(now);
      undo.scale.setScalar(Math.max(SMALLEST, down));
      undo.position.y = UNDO_DROP * (1 - down);
      aim(now, width / height);
      renderer.render(scene, camera);
    },
  };
}
