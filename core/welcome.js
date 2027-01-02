import { sites } from "../sites/index.js";
import { load, onChange, save } from "./settings.js";

const $ = (id) => document.getElementById(id);

async function show() {
  const { agreed } = await load();
  $("agree").hidden = agreed;
  $("done").textContent = agreed ? "Pulse Required is on. Reload your music tabs." : "";
}

$("services").textContent = sites.map(({ service }) => service).join(" and ");
$("agree").onclick = () => save({ agreed: true });
onChange(show, () => {});
show();

// Keep the still picture until the worker draws the first frame.
function startCrate({ currentTarget: stage, pointerType }) {
  const canvas = stage.querySelector("canvas");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  if (pointerType === "touch" || !canvas.transferControlToOffscreen || motion.matches) return;
  stage.removeEventListener("pointerenter", startCrate);
  const worker = new Worker("crate.js");
  const size = () => ({
    width: canvas.clientWidth,
    height: canvas.clientHeight,
    pixelRatio: Math.min(devicePixelRatio, 2),
  });
  const time = () => Number(stage.matches(":hover"));
  const update = () => worker.postMessage({ time: time() });
  const observer = new ResizeObserver(() => worker.postMessage({ size: size() }));
  const events = new AbortController();
  const options = { passive: true, signal: events.signal };
  const stop = () => {
    stage.classList.remove("live");
    observer.disconnect();
    events.abort();
    worker.terminate();
  };
  worker.onerror = stop;
  worker.onmessage = ({ data }) => {
    if (data !== "ready") return stop();
    stage.classList.add("live");
    observer.observe(stage);
    update();
    stage.addEventListener("pointerenter", update, options);
    stage.addEventListener("pointerleave", update, options);
    motion.addEventListener("change", stop, options);
  };
  const picture = canvas.transferControlToOffscreen();
  worker.postMessage({ canvas: picture, size: size(), time: 0 }, [picture]);
}

document.querySelector(".scene").addEventListener("pointerenter", startCrate);
