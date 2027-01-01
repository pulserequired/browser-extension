import { sites } from "../sites/index.js";
import { load, onChange, save } from "./settings.js";

const $ = (id) => document.getElementById(id);

async function show() {
  const { agreed } = await load();
  $("agree").hidden = agreed;
  $("done").textContent = agreed ? "You agreed, and the extension is on. If a music site is open in a tab, reload that tab." : "";
}

$("services").textContent = sites.map(({ service }) => service).join(" and ");
$("agree").onclick = () => save({ agreed: true });
onChange(show, () => {});
show();
