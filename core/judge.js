// "listed": every known artist is on a list. "mixed": another artist on it is not, so the entry can be wrong.
export function judge(artists, index, { useUnconfirmed, allowed }) {
  const hits = [];
  for (const { id, name } of artists) {
    const entry = index.get(id);
    if (entry && !allowed[id] && (entry.confirmed || useUnconfirmed)) hits.push({ id, name: name || entry.name || id, confirmed: entry.confirmed });
  }
  if (!hits.length) return null;
  return { verdict: hits.length === artists.length ? "listed" : "mixed", artists: hits, confirmed: hits.every((hit) => hit.confirmed) };
}
