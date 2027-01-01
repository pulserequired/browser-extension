// The page script can read the site's own objects. The content script can use extension storage.
// They share only the document, so calls between them are DOM events that carry JSON text.
const CALL = "pulse-required:call";
const REPLY = "pulse-required:reply";
const TRACK = "pulse-required:track";
const MODE = "pulse-required:mode";
const READY = "pulse-required:ready";
const LONGEST_CALL_MS = 60_000;

const send = (type, value) => document.dispatchEvent(new CustomEvent(type, { detail: JSON.stringify(value) }));
const receive = (type, handle) => document.addEventListener(type, (event) => handle(JSON.parse(event.detail)));

export function answerCalls(actions) {
  receive(CALL, async ({ number, name, args }) => {
    try {
      if (!Object.hasOwn(actions, name)) throw new Error(`Unknown call: ${name}`);
      send(REPLY, { number, value: (await actions[name](...args)) ?? null });
    } catch (error) {
      send(REPLY, { number, problem: String(error?.message || error), refused: Boolean(error?.refused) });
    }
  });
}

let last = 0;
export function call(name, ...args) {
  const number = `${Date.now()}-${++last}`;
  return new Promise((resolve, reject) => {
    const done = (event) => {
      const reply = JSON.parse(event.detail);
      if (reply.number !== number) return;
      stop();
      if (reply.problem) reject(Object.assign(new Error(reply.problem), { refused: reply.refused }));
      else resolve(reply.value);
    };
    const stop = () => {
      clearTimeout(timer);
      document.removeEventListener(REPLY, done);
    };
    const timer = setTimeout(() => {
      stop();
      reject(new Error("The site did not answer. Reload the page and try again."));
    }, LONGEST_CALL_MS);
    document.addEventListener(REPLY, done);
    send(CALL, { number, name, args });
  });
}

// The page script does nothing until it gets a mode. Either script can start first.
export const tellMode = (mode) => send(MODE, mode);
export const onReady = (handle) => receive(READY, handle);
export function onMode(handle) {
  receive(MODE, handle);
  send(READY, null);
}

export const tellTrack = (track) => send(TRACK, track);
export const onTrack = (handle) => receive(TRACK, handle);
