// Draws the pictures that the crate scene uses as textures: the record sleeves, the wood, the AI tab and the tape labels.
const SLEEVE_PX = 512;
const HALF = SLEEVE_PX / 2;
const FACE = "Archivo, Arial, sans-serif";
const TAB_YELLOW = "#fff500";
const TAB_INK = "#090909";
const TAPE = "#fff500";
const TAPE_INK = "#1b1a17";

// A random source that gives the same numbers each time, so that a still picture and the live scene are equal.
export function seeded(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

// An OffscreenCanvas, because the scene of the page runs in a worker, where no document is.
function surface(width, height) {
  const canvas = new OffscreenCanvas(width, height);
  return [canvas, canvas.getContext("2d")];
}
const fill = (c, color) => {
  c.fillStyle = color;
  c.fillRect(0, 0, c.canvas.width, c.canvas.height);
};
const type = (c, weight, size, wide = false) => {
  c.font = `${weight} ${size}px ${FACE}`;
  c.fontStretch = wide ? "expanded" : "normal";
};

// The marks that a used sleeve has: the ring of the disc, pale edges and paper grain.
function wear(c, random) {
  c.lineWidth = 6;
  c.strokeStyle = "rgba(255,255,255,.06)";
  c.beginPath();
  c.arc(HALF, HALF, 226, 0, Math.PI * 2);
  c.stroke();
  c.lineWidth = 3;
  c.strokeStyle = "rgba(255,255,255,.16)";
  c.strokeRect(1.5, 1.5, SLEEVE_PX - 3, SLEEVE_PX - 3);
  for (let grain = 0; grain < 2600; grain++) {
    c.fillStyle = random() < 0.5 ? "rgba(0,0,0,.035)" : "rgba(255,255,255,.035)";
    c.fillRect(random() * SLEEVE_PX, random() * SLEEVE_PX, 2, 2);
  }
}

// The sheet has four rows of four covers. Exclude the seam around each cover.
export function sleeveArt({ tile }, random, covers) {
  const [canvas, c] = surface(SLEEVE_PX, SLEEVE_PX);
  const cell = covers.width / 4;
  const inset = 2;
  const x = (tile % 4) * cell + inset;
  const y = Math.floor(tile / 4) * cell + inset;
  const size = cell - 2 * inset;
  // Keep Vera above the front rail of the crate.
  const width = tile === 0 ? 390 : SLEEVE_PX;
  if (tile === 0) {
    fill(c, "#fff500");
    c.fillStyle = "#ff2079";
    c.fillRect(0, 308, SLEEVE_PX, 204);
  }
  c.drawImage(covers, x, y, size, size, (SLEEVE_PX - width) / 2, 0, width, width);
  wear(c, random);
  return canvas;
}

// The back of a sleeve: lines that look like a list of songs. The scene gives each back the colour of its record.
export function backArt(random) {
  const [canvas, c] = surface(256, 256);
  fill(c, "#ffffff");
  c.fillStyle = "rgba(0,0,0,.5)";
  for (let row = 0; row < 9; row++) c.fillRect(20, 30 + row * 14, 60 + random() * 70, 4);
  c.fillRect(196, 204, 40, 30);
  for (let grain = 0; grain < 900; grain++) {
    c.fillStyle = "rgba(0,0,0,.03)";
    c.fillRect(random() * 256, random() * 256, 2, 2);
  }
  return canvas;
}

export function woodArt(random) {
  const [canvas, c] = surface(512, 256);
  fill(c, "#cdaa78");
  for (let grain = 0; grain < 260; grain++) {
    const y = random() * 256;
    const bend = random() * 5;
    c.strokeStyle = `rgba(${random() < 0.3 ? "255,236,200" : "92,56,22"},${0.04 + random() * 0.13})`;
    c.lineWidth = 0.6 + random() * 1.6;
    c.beginPath();
    for (let x = 0; x <= 512; x += 16) c.lineTo(x, y + Math.sin(x / 90 + y) * bend);
    c.stroke();
  }
  for (let knot = 0; knot < 3; knot++) {
    const x = random() * 512;
    const y = random() * 256;
    for (let ring = 5; ring > 0; ring--) {
      c.strokeStyle = `rgba(74,42,14,${0.1 + 0.05 * (5 - ring)})`;
      c.lineWidth = 1.2;
      c.beginPath();
      c.ellipse(x, y, ring * 4.2, ring * 1.9, 0, 0, Math.PI * 2);
      c.stroke();
    }
  }
  return canvas;
}

export function tabArt() {
  const [canvas, c] = surface(128, 80);
  fill(c, TAB_YELLOW);
  c.fillStyle = TAB_INK;
  c.textAlign = "center";
  c.textBaseline = "middle";
  type(c, 800, 50, true);
  c.fillText("AI", 64, 40);
  return canvas;
}

export function tapeArt(word, random) {
  const [canvas, c] = surface(384, 96);
  c.fillStyle = TAPE;
  c.beginPath();
  for (let x = 0; x <= 384; x += 8) c.lineTo(x, 4 + random() * 3);
  for (let x = 384; x >= 0; x -= 8) c.lineTo(x, 92 - random() * 3);
  c.fill();
  c.fillStyle = TAPE_INK;
  c.textAlign = "center";
  c.textBaseline = "middle";
  type(c, 800, 52, true);
  c.fillText(word, 192, 50);
  return canvas;
}
