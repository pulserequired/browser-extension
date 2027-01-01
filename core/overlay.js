import look from "./look.css";
import panelLook from "./panel.css";
import { backupStore } from "./backups.js";
import { count, make } from "./dom.js";
import { putBack, readPlaylist, removeTracks, review } from "./playlist.js";

const TOAST_MS = 8000;
const TERMS = "https://pulserequired.com/terms/";
const PRIVACY = "https://pulserequired.com/privacy/";

const link = (href, textContent) => make("a", { href, textContent, target: "_blank", rel: "noopener" });
const legal = (start) => [start, link(TERMS, "Terms"), " and the ", link(PRIVACY, "privacy policy"), "."];

// All tabs of the site share the lock, so only one of them changes a playlist at a time.
// A content script of Firefox cannot use the promise of request(), and the lock takes only a promise of the page.
const alone = (playlistId, job) =>
  new Promise((resolve, reject) => {
    const held = window.Promise.withResolvers();
    navigator.locks.request(`pulse-required:${playlistId}`, { ifAvailable: true }, (lock) => {
      if (!lock) return reject(new Error("Another tab changes this playlist now. Wait, then try again."));
      job()
        .then(resolve, reject)
        .finally(() => held.resolve());
      return held.promise;
    });
  });

export function makeOverlay({ site, call, state }) {
  const host = make("div");
  host.style.setProperty("display", "block", "important"); // Spotify hides each foreign div in the body
  host.style.colorScheme = site.look.scheme;
  host.style.setProperty("--player-height", site.look.playerHeight);
  const root = host.attachShadow({ mode: "open" });
  // The site has keyboard shortcuts on the document. Keys for the panel must not reach them.
  for (const type of ["keydown", "keyup", "keypress"]) host.addEventListener(type, (event) => event.stopPropagation());

  const title = make("h1", { tabIndex: -1 });
  const message = make("p", { role: "status" });
  const problem = make("p", { role: "alert", className: "bad", hidden: true });
  const body = make("main");
  const footer = make("footer");
  const dialog = make(
    "dialog",
    {},
    make("header", {}, title, make("button", { textContent: "Close", onclick: () => dialog.close() })),
    make("div", { className: "news" }, problem, message),
    body,
    footer,
  );
  dialog.ariaLabel = "Clean playlists";
  const toasts = make("div", { role: "status" });
  root.append(make("style", { textContent: look + panelLook }), dialog, toasts);

  let playlists = [];
  let results = new Map(); // playlist ID to its matches
  let working = false;
  let removeToast = () => {};
  let warned = false; // The warning shows until the first removal.

  const store = backupStore(chrome.storage.local, site);
  const flagKey = (name) => `${name}:${site.id}`;
  const flag = async (name) => Boolean((await chrome.storage.local.get(flagKey(name)))[flagKey(name)]);
  const setFlag = (name) => chrome.storage.local.set({ [flagKey(name)]: true });
  // A site wants a link to the item next to the data that it gave.
  const source = (href) => (href ? [Object.assign(link(href, `Open on ${site.service}`), { className: "source" })] : []);

  function show(heading, content, bottom) {
    title.textContent = heading;
    body.replaceChildren(...content);
    footer.replaceChildren(...bottom);
    footer.hidden = !bottom.length;
    body.scrollTop = 0;
    title.focus();
  }

  // One job at a time: the buttons do nothing until the job ends.
  async function busy(text, job) {
    problem.hidden = true;
    message.textContent = text;
    working = body.inert = footer.inert = true;
    title.focus();
    let outcome = "";
    try {
      outcome = (await job()) ?? "";
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
    } finally {
      working = body.inert = footer.inert = false;
      message.textContent = outcome;
    }
  }

  async function check(playlist) {
    const content = await readPlaylist(call, playlist.id);
    const { settings, index } = state();
    const matches = review(content, index, settings);
    results.set(playlist.id, { matches, size: content.tracks.length });
    return matches;
  }

  function showSetup({ clientId, redirect }) {
    const input = make("input", { type: "text", value: clientId, placeholder: "Client ID", ariaLabel: "Client ID", autocomplete: "off", spellcheck: false });
    const agree = make("input", { type: "checkbox", onchange: () => (start.disabled = !agree.checked) });
    const signIn = () =>
      busy("Sign in in the window of Spotify...", async () => {
        await call("signIn", input.value.trim());
        await showPlaylists();
      });
    const start = make("button", { className: "main wide", textContent: "Sign in to Spotify", onclick: signIn, disabled: true });
    show(
      `Connect ${site.service}`,
      [
        make("p", { textContent: "To change playlists, Spotify asks for a free key of your own. You make it once. After a restart of the browser, sign in again. Mark, hide and skip work without it." }),
        make(
          "ol",
          {},
          make("li", {}, "Open the ", link("https://developer.spotify.com/dashboard", "Spotify developer page"), " and sign in. Your account needs Premium."),
          make("li", {}, "Select Create app. Use any name and description, and tick Web API."),
          make("li", {}, "Paste this address as the Redirect URI: ", make("code", { textContent: redirect }), " ", make("button", { textContent: "Copy", onclick: ({ target }) => navigator.clipboard.writeText(redirect).then(() => (target.textContent = "Copied")) })),
          make("li", {}, "Save, then copy the Client ID of the app and paste it here:"),
        ),
        input,
      ],
      [make("label", {}, agree, make("span", {}, ...legal("I agree to the "))), start],
    );
  }

  function showConsent() {
    const turnOn = () =>
      busy("", async () => {
        await setFlag("cleaner");
        await enter();
      });
    show(
      "Turn on the playlist cleaner?",
      [...site.cleaner.consent.map((textContent) => make("p", { textContent })), make("p", {}, ...legal("Read the "))],
      [make("button", { className: "main wide", textContent: "I accept the risk. Turn it on", onclick: turnOn })],
    );
  }

  async function disconnect(before) {
    await busy("", async () => {
      await before?.();
      await call("signOut");
      showSetup(await call("state"));
    });
  }

  function showDisconnect(copies) {
    const leave = (textContent, className, before) => make("button", { textContent, className, onclick: () => disconnect(before) });
    message.textContent = "";
    show(
      `Disconnect ${site.service}`,
      [make("p", { textContent: `This browser has ${count(copies, "undo record")}. Without a record, you cannot put its songs back. A record that you keep goes away ${site.cleaner.undoDays} days after the removal.` })],
      [
        leave("Delete the undo records and disconnect", "main wide", store.clear),
        leave("Keep the undo records and disconnect", "wide"),
        make("button", { className: "wide", textContent: "Back", onclick: () => busy("", showHome) }),
      ],
    );
  }

  async function enter() {
    const account = site.hasAccount && (await call("state"));
    if (account && !account.ready) showSetup(account);
    else await showPlaylists();
  }

  async function showPlaylists() {
    playlists = await call("playlists");
    await showHome();
  }

  async function showHome() {
    const undo = await store.all();
    const rows = playlists.map((playlist) => {
      const result = results.get(playlist.id);
      const status = !result ? "Check" : result.matches.length ? `Review ${result.matches.length}` : `No AI artists in ${count(result.size, "song")}`;
      const open = () =>
        busy(`Checking ${playlist.title}...`, async () => {
          const matches = await check(playlist);
          if (matches.length) showReview(playlist);
          else await showHome();
          return matches.length ? "" : `${playlist.title}: no artist is on a list.`;
        });
      return make("li", { className: "row" }, make("span", {}, playlist.title, make("br"), ...source(playlist.link)), make("button", { textContent: status, ariaLabel: `${status}: ${playlist.title}`, onclick: open }));
    });
    const checkAll = () =>
      busy("Checking...", async () => {
        try {
          for (const [at, playlist] of playlists.entries()) {
            message.textContent = `Checking ${at + 1} of ${playlists.length}: ${playlist.title}`;
            await check(playlist);
          }
        } finally {
          await showHome();
        }
        const found = [...results.values()].reduce((sum, { matches }) => sum + matches.length, 0);
        return found ? `Found ${count(found, "song")} to review.` : "No artist in your playlists is on a list.";
      });
    const undoRows = undo.map((backup) => {
      const gone = backup.order.filter((track) => track.gone).length;
      const run = () =>
        busy("Putting the songs back...", async () => {
          const { restored, lost } = await alone(backup.playlistId, () => putBack(call, store, backup.key));
          results.delete(backup.playlistId);
          await showHome();
          return `${count(restored, "song")} put back.${lost ? ` ${site.service} refused ${count(lost, "song")}.` : ""} Reload the page to see the change.`;
        });
      const forget = async ({ target }) => {
        const sure = "Forget for ever?";
        if (target.textContent !== sure) {
          target.textContent = target.ariaLabel = sure;
          return;
        }
        await store.drop(backup.key);
        await showHome();
      };
      const when = make("span", { className: "soft", textContent: ` ${count(gone, "song")}, ${new Date(backup.when).toLocaleString()}` });
      const name = make("span", {}, backup.title, when, make("br"), ...source(backup.link));
      return make("li", { className: "row" }, name, make(
        "span",
        { className: "tools" },
        make("button", { textContent: "Put back", ariaLabel: `Put back: ${backup.title}`, onclick: run }),
        make("button", { textContent: "Forget", ariaLabel: `Forget this undo: ${backup.title}`, onclick: forget }),
      ));
    });
    const { undoDays } = site.cleaner;
    const expiry = undoDays ? [make("p", { className: "soft", textContent: `An undo record goes away after ${undoDays} days.` })] : [];
    const turnOff = () =>
      busy("", async () => {
        await chrome.storage.local.remove(flagKey("cleaner"));
        dialog.close();
      });
    show(
      "Clean playlists",
      [
        make("p", { className: "soft", textContent: playlists.length ? "You see only the playlists that you own." : `No playlist of your own was found. Sign in to ${site.service} first.` }),
        make("ul", {}, ...rows),
        ...(site.hasAccount
          ? [make("p", {}, make("button", { textContent: `Disconnect ${site.service}`, onclick: () => (undo.length ? showDisconnect(undo.length) : disconnect()) }))]
          : []),
        ...(site.cleaner.consent ? [make("p", {}, make("button", { textContent: "Turn off the playlist cleaner", onclick: turnOff }))] : []),
        ...(undoRows.length ? [make("h2", { textContent: "Undo" }), ...expiry, make("ul", {}, ...undoRows)] : []),
      ],
      playlists.length ? [make("button", { className: "main wide", textContent: "Check all playlists", onclick: checkAll })] : [],
    );
  }

  function showReview(playlist) {
    const { matches, size } = results.get(playlist.id);
    const boxes = matches.map(({ track, doubt }) => make("input", { type: "checkbox", checked: !doubt, value: track.entry, onchange: () => update() }));
    const remove = make("button", { className: "main wide" });
    const update = () => {
      const ticked = matches.reduce((sum, { copies }, at) => sum + (boxes[at].checked ? copies : 0), 0);
      remove.textContent = `Remove ${count(ticked, "song")}`;
      remove.disabled = !ticked;
    };
    const tick = (checked) => {
      for (const box of boxes) box.checked = checked;
      update();
    };
    remove.onclick = () =>
      busy("Removing...", async () => {
        const entries = new Set(boxes.filter((box) => box.checked).map((box) => box.value));
        let removed;
        warned = true;
        await setFlag("warned");
        try {
          removed = await alone(playlist.id, () => removeTracks(call, store, playlist.id, entries));
        } catch (error) {
          throw new Error(`${error.message} If some songs are gone, go back and use Undo.`);
        }
        results.delete(playlist.id);
        await showHome();
        return `${count(removed, "song")} removed. To go back, use Undo. Reload the page to see the change.`;
      });
    const rows = matches.map(({ track, artists, doubt, copies }, at) =>
      make(
        "li",
        { className: "row track" },
        make(
          "label",
          {},
          boxes[at],
          make(
            "span",
            {},
            make("strong", { textContent: copies > 1 ? `${track.title} (${copies} copies)` : track.title }),
            make("span", { textContent: artists.map((artist) => artist.name).join(", ") }),
            ...(doubt ? [make("span", { className: "warn", textContent: doubt })] : []),
          ),
        ),
        ...source(track.link),
      ),
    );
    show(
      playlist.title,
      [
        make(
          "div",
          { className: "tools" },
          make("button", { textContent: "Back", onclick: () => busy("", showHome) }),
          make("button", { textContent: "Tick all", onclick: () => tick(true) }),
          make("button", { textContent: "Tick none", onclick: () => tick(false) }),
        ),
        ...source(playlist.link),
        make("p", { className: "soft", textContent: `${matches.length} of ${count(size, "song")} to review. A list can be wrong, so listen first if you are not sure.` }),
        make("ul", {}, ...rows),
      ],
      [...(warned ? [] : [make("p", { className: "warn", textContent: site.cleaner.warning })]), remove],
    );
    update();
  }

  const attach = () => host.isConnected || document.body.append(host);

  return {
    openCleaner() {
      attach();
      if (!dialog.open) dialog.showModal();
      if (working) return;
      results = new Map();
      playlists = [];
      show("Clean playlists", [], []);
      busy("Reading your playlists...", async () => {
        if (!state().index.size) throw new Error("The lists of AI artists are not here yet. Check the connection, then open this again.");
        warned = await flag("warned");
        if (site.cleaner.consent && !(await flag("cleaner"))) showConsent();
        else await enter();
      });
    },
    toast(text, options = []) {
      attach();
      removeToast();
      const close = () => {
        clearTimeout(timer);
        box.remove();
      };
      const closeLater = () => setTimeout(() => (box.matches(":hover, :focus-within") ? (timer = closeLater()) : close()), TOAST_MS);
      let timer = closeLater();
      const buttons = options.map((option) => make("button", { textContent: option.text, onclick: () => (option.run(), close()) }));
      const box = make("div", { className: "toast" }, make("p", { textContent: text }), make("div", { className: "tools" }, ...buttons, make("button", { textContent: "Close", onclick: close })));
      removeToast = close;
      toasts.append(box);
    },
  };
}
