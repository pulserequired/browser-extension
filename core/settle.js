// A site can send the old playlist for a moment after a change (YouTube Music: 1.1 s, measured 2026-12-24).
// A decision on old data loses or doubles songs, so each read waits until the last change is old enough.
const CHANGES = new Set(["remove", "add", "move", "insert"]);
const SETTLE_MS = 4000;

export function settled(call, settleMs = SETTLE_MS) {
  const changed = new Map();
  return async (name, playlistId, ...args) => {
    if (name === "tracks") {
      const wait = (changed.get(playlistId) ?? -Infinity) + settleMs - Date.now();
      if (wait > 0) await new Promise((done) => setTimeout(done, wait));
    }
    try {
      return await call(name, playlistId, ...args);
    } finally {
      if (CHANGES.has(name)) changed.set(playlistId, Date.now());
    }
  };
}

// Each call starts at least this long after the end of the one before, so requests do not come as a flood.
export function spaced(run, gapMs) {
  let free = Promise.resolve();
  return (...args) => {
    const result = free.then(() => run(...args));
    const rest = () => new Promise((done) => setTimeout(done, gapMs));
    free = result.then(rest, rest);
    return result;
  };
}
