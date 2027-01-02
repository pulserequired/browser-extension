import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { NAME } from "../core/name.js";
import "../build.mjs";

const MOST_NAME = { dist: 75, "dist-firefox": 45 }; // also 45 in Edge Add-ons, which gets the name of Firefox
const MOST_DESCRIPTION = 132;

for (const folder of ["dist", "dist-firefox"]) {
  const file = (name) => new URL(`../${folder}/${name}`, import.meta.url);
  const text = (name) => readFileSync(file(name), "utf8");
  const manifest = JSON.parse(text("manifest.json"));
  const scripts = readdirSync(file(".")).filter((name) => name.endsWith(".js"));

  test(`${folder}: the name and the description fit the stores`, () => {
    assert.ok(manifest.name.startsWith(NAME));
    assert.ok(manifest.name.length <= MOST_NAME[folder], manifest.name);
    assert.ok(manifest.description.length <= MOST_DESCRIPTION);
    for (const page of ["popup.html", "welcome.html"]) assert.ok(text(page).includes(NAME) && !text(page).includes("{{"), page);
  });

  test(`${folder}: only the welcome page can start the crate`, () => {
    assert.deepEqual(scripts.filter((name) => text(name).includes('"crate.js"')), ["welcome.js"]);
    assert.deepEqual(scripts.filter((name) => text(name).includes("sleeves.webp")), ["crate.js"]);
    assert.equal(manifest.web_accessible_resources, undefined);
  });

  test(`${folder}: no script comes from a server or from text`, () => {
    for (const page of ["popup.html", "welcome.html"]) assert.doesNotMatch(text(page), /<script[^>]+src="[^"]*:/);
    for (const name of scripts) assert.doesNotMatch(text(name), /\beval\(|new Function\(|importScripts\(|\bimport\(/, name);
  });

  test(`${folder}: the licences and the icons are in the build`, () => {
    const icons = Object.values(manifest.icons).flatMap((icon) => [icon, icon.replace(".png", "-black.png")]);
    const themed = (manifest.action.theme_icons ?? []).flatMap(({ light, dark }) => [light, dark]);
    for (const name of ["LICENSE", "brand/OFL.txt", "brand/three-LICENSE.txt", ...icons, ...themed]) assert.ok(existsSync(file(name)), name);
  });
}
