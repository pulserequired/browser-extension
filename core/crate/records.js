// The first nine tiles parody classic albums. The next five parody AI releases.
const firstAI = 9;
const record = (tile, title, spine) => ({ tile, title, spine, listed: tile >= firstAI });

// The order starts at the front of the crate.
export const RECORDS = [
  record(0, "Aladdin Stray", "#fff500"),
  record(1, "Tabby Road", "#ff2079"),
  record(9, "Resilient Stray", "#d51426"),
  record(2, "Nevermind the Fish", "#00bbcd"),
  record(3, "The Velvet Underground & Meow", "#fff9ed"),
  record(10, "Floating on Meows", "#00aaa0"),
  record(11, "Unfurled", "#090909"),
  record(4, "Meezer", "#009be8"),
  record(5, "Wish You Were Fur", "#fff9ed"),
  record(6, "Let It Purr", "#090909"),
  record(12, "Pawpaoutai", "#f45c18"),
  record(7, "In the Court of the Crimson Kitten", "#ff5010"),
  record(13, "Don't Tread on My Tail", "#00505b"),
  record(8, "The Cat Machine", "#ff1727"),
];
