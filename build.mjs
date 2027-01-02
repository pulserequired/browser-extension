// Makes the extension in dist/ (Chrome, Brave, Edge) and dist-firefox/. A new site needs a folder in sites/ and a line in sites/index.js.
import { build } from "esbuild";
import { cpSync, readFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NAME } from "./core/name.js";
import { sites } from "./sites/index.js";

const WEBSITE = "https://pulserequired.com/extension/";
const OLDEST_CHROME = "123";
const OLDEST_FIREFOX = "142.0"; // Firefox 142 for Android is the first that reads data_collection_permissions
// Keeps the sign-in address of Firefox the same, because Firefox makes it from this ID.
const GECKO_ID = "extension@pulserequired.com";
// The Chrome Web Store takes a name of 75 characters. Firefox and Edge Add-ons take 45, so they get the short one.
const LONG_NAME = `${NAME}: AI Music Blocker for Spotify & YouTube Music`;
const SHORT_NAME = `${NAME}: AI Music Blocker`;
// Keeps the ID of an unpacked build the same. After the first upload, put the public key of the Chrome Web Store here.
const PUBLIC_KEY =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA9L6QvIjHBgvAEn7PQy01XmFokMZf9RhCbGSQGS+1g8+X4pE5f62OsNfrMuCmbPHkK0yymTgwm1LQnlM/UWfDPb4CxQVbCZX/OTW1EzkcySeFms/CHHs/VRmipjXg2Ocq2ezfrrUIAt/xYoMtRwQ8OLOPm3KtxcjqB/bMjZu0iFhY/Ea4HTGVyHvtW5FGexy3tzXBVt7Mbh2A9Bk6ueWAKOOjZJiRbZ2Q2qnpymAJHvTsQA7PAIpvnXbMF5WBkocg5jHm6XbJwx5XB+kBNCFvQ2zjEC0y/JPFbB0dWXpky7rIJlzf5eg2eCC2gXf8h8LJMLWzffmQ6uhkft8Ms/vg2wIDAQAB";
const root = fileURLToPath(new URL(".", import.meta.url));
const ICON_SIZES = [16, 20, 24, 32, 40, 48, 64, 128];
const icons = Object.fromEntries(ICON_SIZES.map((px) => [px, `icon-${px}.png`]));
const blackIcon = (px) => `icon-${px}-black.png`;
const action = { default_popup: "popup.html", default_icon: icons };
const mark = readFileSync(`${root}core/icons/icon.svg`, "utf8").trim().replace("<svg ", '<svg width="40" height="40" aria-hidden="true" ');
const targets = [
  {
    folder: "dist",
    engine: `chrome${OLDEST_CHROME}`,
    own: { key: PUBLIC_KEY, minimum_chrome_version: OLDEST_CHROME, background: { service_worker: "background.js" } },
  },
  {
    folder: "dist-firefox",
    engine: `firefox${Number.parseInt(OLDEST_FIREFOX)}`,
    own: {
      name: SHORT_NAME,
      // "light" is for a toolbar with light text, so it is the yellow logo.
      action: { ...action, theme_icons: ICON_SIZES.map((size) => ({ light: icons[size], dark: blackIcon(size), size })) },
      browser_specific_settings: {
        gecko: {
          id: GECKO_ID,
          strict_min_version: OLDEST_FIREFOX,
          // The Spotify sign-in and the playlist requests send data of the user out of the browser.
          data_collection_permissions: { required: ["authenticationInfo", "websiteContent"] },
        },
      },
      background: { scripts: ["background.js"] },
    },
  },
];

const pages = ({ home }) => [`${home}*`];
const manifest = {
  manifest_version: 3,
  name: LONG_NAME,
  short_name: NAME,
  description: "Mark, hide or skip artists on public AI lists on Spotify and YouTube Music, and remove their songs from your playlists.",
  version: "0.3.0",
  homepage_url: WEBSITE,
  icons,
  action,
  permissions: ["storage", "unlimitedStorage", "identity"],
  content_scripts: [
    { matches: sites.flatMap(pages), js: ["content.js"], css: ["marks.css"], run_at: "document_start" },
    ...sites.map((site) => ({ matches: pages(site), js: [`${site.id}.js`], run_at: "document_start", world: "MAIN" })),
  ],
};
for (const { folder, engine, own } of targets) {
  const out = `${root}${folder}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const options = {
    bundle: true,
    format: "iife",
    target: engine,
    charset: "utf8",
    loader: { ".css": "text" },
    outdir: out,
    logLevel: "warning",
  };
  // three.js is most of this file. The names stay, so a reviewer of a store can read it.
  await build({ ...options, entryPoints: { crate: `${root}core/crate.js` }, minifySyntax: true, minifyWhitespace: true });
  await build({
    ...options,
    entryPoints: {
      background: `${root}core/background.js`,
      content: `${root}core/content.js`,
      popup: `${root}core/popup.js`,
      welcome: `${root}core/welcome.js`,
      ...Object.fromEntries(sites.map(({ id }) => [id, `${root}sites/${id}/page.js`])),
    },
  });
  for (const file of ["popup.html", "welcome.html"]) {
    const page = readFileSync(root + "core/" + file, "utf8");
    writeFileSync(out + "/" + file, page.replace("<!-- PR -->", mark).replaceAll("{{name}}", NAME));
  }
  for (const file of ["look.css", "marks.css"]) cpSync(`${root}core/${file}`, `${out}/${file}`);
  cpSync(`${root}core/brand`, `${out}/brand`, { recursive: true });
  cpSync(`${root}LICENSE`, `${out}/LICENSE`);
  for (const file of [...Object.values(icons), ...ICON_SIZES.map(blackIcon)]) cpSync(`${root}core/icons/${file}`, `${out}/${file}`);
  writeFileSync(`${out}/manifest.json`, JSON.stringify({ ...manifest, ...own }, null, 2) + "\n");
}
