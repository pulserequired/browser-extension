import { DAY_MS } from "./lists.js";

const BACKUP = "backup:";

// The undo copies of one site. One storage key for each copy, so two tabs cannot overwrite each other.
export function backupStore(area, { id, cleaner }, now = Date.now) {
  const drop = (key) => area.remove(BACKUP + key);
  async function all() {
    const items = Object.entries(await area.get(null)).filter(([key, copy]) => key.startsWith(BACKUP) && copy.site === id);
    const found = items.map(([, copy]) => copy).sort((a, b) => b.when - a.when);
    const tooOld = (copy) => now() - copy.when > (cleaner.undoDays ?? Infinity) * DAY_MS;
    await Promise.all(found.filter(tooOld).map((copy) => drop(copy.key)));
    return found.filter((copy) => !tooOld(copy));
  }
  return {
    all,
    save: (copy) => area.set({ [BACKUP + copy.key]: { ...copy, site: id } }),
    drop,
    clear: async () => Promise.all((await all()).map((copy) => drop(copy.key))),
  };
}
