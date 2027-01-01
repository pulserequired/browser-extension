import { downloads } from "../lists.js";
import { makeAccount } from "../sites/spotify/account.js";
import { sites } from "../sites/index.js";
import { backupStore } from "./backups.js";
import { refreshLists } from "./lists.js";
import { load } from "./settings.js";

// Sites where a playlist change needs a sign-in of its own.
const accounts = {
  spotify: makeAccount({
    local: chrome.storage.local,
    session: chrome.storage.session,
    redirect: chrome.identity.getRedirectURL(),
    authorize: (url) => chrome.identity.launchWebAuthFlow({ url, interactive: true }),
  }),
};

let running;
const refresh = () => (running ??= refreshLists(downloads, chrome.storage.local).finally(() => (running = undefined)));

// A read drops the undo copies that are too old, also if the user never opens the panel.
for (const site of sites) backupStore(chrome.storage.local, site).all();

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  refresh();
  if ((reason === "install" || reason === "update") && !(await load()).agreed) chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });
});
chrome.runtime.onStartup.addListener(refresh);
chrome.runtime.onMessage.addListener((message, sender, answer) => {
  if (message?.type === "refresh-lists") refresh().then(() => answer(true));
  else if (message?.type === "account") {
    Promise.resolve(accounts[message.site][message.name](...message.args)).then(
      (value) => answer({ value }),
      (error) => answer({ problem: error.message, refused: Boolean(error.refused) }),
    );
  } else return;
  return true;
});
