// Satire of the music business. Each band and each title is invented.
const record = (tile, title, band, spine, { listed = false, toTheEdge = false } = {}) => ({ tile, title, band, spine, listed, toTheEdge });
const AI = { listed: true };

// The order starts at the front of the crate.
export const RECORDS = [
  record(0, "Played by Paw", "Vera", "#fff500", { toTheEdge: true }),
  record(1, "Farewell Tour, Again", "The Grey Yowlers", "#ff2079", { toTheEdge: true }),
  record(3, "Beats by Nobody", "Various Absentees", "#b79cff", AI),
  record(2, "Crying (Sponsored)", "Kiki Glimmer", "#8cf0c8"),
  record(4, "I Love You, Ages 18 to 34", "Romeo Beta", "#e8112d", AI),
];
