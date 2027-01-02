// Satire of the music business. Each band and each title is invented.
const record = (tile, title, band, spine, { listed = false } = {}) => ({ tile, title, band, spine, listed });
const AI = { listed: true };

// The order starts at the front of the crate.
export const RECORDS = [
  record(0, "Played by Paw", "Vera", "#fff500"),
  record(1, "Farewell Tour, Again", "The Grey Yowlers", "#14245c"),
  record(3, "Beats by Nobody", "Various Absentees", "#e4e1d8", AI),
  record(2, "Crying (Sponsored)", "Kiki Glimmer", "#9adcf5"),
  record(4, "I Love You, Ages 18 to 34", "Romeo Beta", "#ffb8cf", AI),
];
