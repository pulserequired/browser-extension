export function make(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// A tool must not hide a paid card. These are the labels of such a card.
const SPONSORED = /^(sponsored|advertisement|promoted)$/i;
export const isSponsored = (row) => [...row.querySelectorAll("*")].some((node) => !node.childElementCount && SPONSORED.test(node.textContent.trim()));

export const count = (number, noun) => `${number} ${noun}${number === 1 ? "" : "s"}`;
