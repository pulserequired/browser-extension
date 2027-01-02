// The yellow logo does not show on a light toolbar. Firefox reads theme_icons from the manifest.
// Chromium has no such key, so a page of the extension sets the icon.
export function matchToolbar() {
  const { default_icon: yellow, theme_icons: firefoxDoesIt } = chrome.runtime.getManifest().action;
  if (firefoxDoesIt) return;
  const black = Object.fromEntries(Object.entries(yellow).map(([px, file]) => [px, file.replace(".png", "-black.png")]));
  const light = matchMedia("(prefers-color-scheme: light)");
  const setIcon = () => chrome.action.setIcon({ path: light.matches ? black : yellow });
  light.addEventListener("change", setIcon);
  setIcon();
}
