// The record crate of the home page. `draw(time)` puts each record and the camera in the place for that point of
// the story, so the scroll can run it forward and back. Lengths are in centimetres.
import { BoxGeometry, CanvasTexture, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, PlaneGeometry, RepeatWrapping, Scene, ShadowMaterial, SRGBColorSpace, Vector3, WebGLRenderer } from "three";
import { backArt, seeded, sleeveArt, tabArt, tapeArt, woodArt } from "./art.js";
import { BOARD, crateBoards, CUES, frontWall, glide, INNER, LEAN, LIFT, listed, LOOSE, mix, PARTS, pose, present, SLEEVE, SLAT, SLEEVE_THICK, SMALLEST, span, TAB, tabAt, tabOut, UNDO_AT, UNDO_DROP, undoDown, undoRoom, WALL } from "./motion.js";
import { RECORDS } from "./records.js";

export { PARTS };

const NEAR = 10;
const FAR = 600;
// The share of the picture that stays empty on each side of the scene.
const MARGIN = 0.05;
const KEY_LIGHT = { from: new Vector3(-42, 112, 46), to: new Vector3(-16, 8, -8) };
const SHADOW_WAY = KEY_LIGHT.to.clone().sub(KEY_LIGHT.from);
const ART_SEED = 412;
const PAPER = new Color(0xefe5d0);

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
    for (const size of crateBoards()) made.add(board(...size));
    const farZ = INNER.depth / 2 + BOARD / 2;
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
    const loose = { x: (random() - 0.5) * LOOSE.x, roll: (random() - 0.5) * LOOSE.roll };
    let tab = null;
    if (record.listed) {
      tab = new Mesh(tabShape, [tabEdge, tabEdge, tabEdge, tabEdge, tabFace, tabFace]);
      tab.position.set(tabAt(at).x, tabAt(at).y, 0);
      tab.castShadow = true;
      whole.add(tab);
    }
    scene.add(whole);
    return { whole, tab, loose, at };
  });

  function place({ whole, tab, loose, at }, time, shares) {
    const { position, rotation } = pose(at, time, loose, shares);
    whole.position.set(...position);
    whole.rotation.set(...rotation);
    if (tab) tab.scale.y = Math.max(0.001, tabOut(listed.indexOf(at), time));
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
