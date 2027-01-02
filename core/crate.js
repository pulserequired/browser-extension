// The worker draws the crate until it reaches the target position.
import { crateScene } from "./crate/scene.js";

const FOLLOW_PER_SECOND = 12;
const CLOSE_ENOUGH = 0.0008;
const SLOW_ENOUGH = 0.004;
const FIRST_STEP_S = 1 / 60;
const LONGEST_STEP_S = 0.1;
const FACE = new FontFace("Archivo", "url(brand/archivo.woff2)", { weight: "400 800", stretch: "100% 125%" });

let scene = null;
let size = null;
let wanted = 0;
let shown = 0;
let speed = 0;
let frame = 0;
let before = null;

const paint = () => scene.draw(shown, size.width, size.height, size.pixelRatio);
function rest() {
  shown = wanted;
  speed = 0;
  paint();
}
function step(now) {
  frame = 0;
  const seconds = before === null ? FIRST_STEP_S : Math.min(LONGEST_STEP_S, Math.max(0, (now - before) / 1000));
  before = now;
  const gap = shown - wanted;
  const pull = speed + FOLLOW_PER_SECOND * gap;
  const fade = Math.exp(-FOLLOW_PER_SECOND * seconds);
  shown = wanted + (gap + pull * seconds) * fade;
  speed = (pull - FOLLOW_PER_SECOND * (gap + pull * seconds)) * fade;
  if (Math.abs(wanted - shown) < CLOSE_ENOUGH && Math.abs(speed) < SLOW_ENOUGH) return rest();
  frame = requestAnimationFrame(step);
  paint();
}

onmessage = async ({ data }) => {
  if (data.size) size = data.size;
  if (data.time !== undefined) wanted = data.time;
  if (data.canvas) {
    try {
      const [font, covers] = await Promise.all([
        FACE.load(),
        fetch("brand/sleeves.webp").then(response => response.blob()).then(blob => createImageBitmap(blob)),
      ]);
      self.fonts.add(font);
      scene = crateScene(data.canvas, { covers });
      covers.close();
      rest();
      postMessage("ready");
    } catch {
      postMessage("failed");
    }
  } else if (scene && data.size && !frame) {
    rest();
  } else if (scene && !frame && shown !== wanted) {
    before = null;
    frame = requestAnimationFrame(step);
  }
};
