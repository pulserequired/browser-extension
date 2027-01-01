const API = "https://api.spotify.com/v1";
const ACCOUNTS = "https://accounts.spotify.com";
const SCOPES = "playlist-read-private playlist-read-collaborative playlist-modify-public playlist-modify-private";
const CLIENT_ID = /^[0-9a-f]{32}$/;
const SAVED = "spotify"; // { clientId }, in local storage
const SIGNED_IN = "spotify-session"; // { token, expires, refresh }, in session storage: no token goes to disk
const PAGE_GAP_MS = 500; // between the pages of a list, and between playlists
const TOKEN_SPARE_MS = 60_000;
const LONGEST_REQUEST_MS = 20_000;
const LONGEST_WAIT_S = 20; // the browser stops a background script that is idle for 30 s
const USUAL_WAIT_S = 3;
const MAX_TRIES = 4;
const VERIFIER_BYTES = 48;
const STATE_BYTES = 16;

const SIGN_IN_AGAIN = "Spotify ended the sign-in. Close this panel, then open it again to sign in.";

const base64Url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
const randomText = (size) => base64Url(crypto.getRandomValues(new Uint8Array(size)));

/* local and session: chrome.storage areas. authorize(url): shows the page of Spotify and gives the address that it returns to.
   Spotify has no ID for an entry of a playlist, so each answer of "tracks" says byPosition. */
export function makeAccount({ local, session, authorize, redirect, download = (...args) => fetch(...args), pause = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
  const saved = async () => (await local.get(SAVED))[SAVED] ?? {};
  const signedIn = async () => (await session.get(SIGNED_IN))[SIGNED_IN] ?? {};
  const dropTokens = () => session.remove(SIGNED_IN);

  async function send(url, options) {
    try {
      return await download(url, { ...options, signal: AbortSignal.timeout(LONGEST_REQUEST_MS) });
    } catch {
      throw new Error("Could not reach Spotify. Check your internet connection.");
    }
  }

  async function signOut() {
    await dropTokens();
    await local.remove(SAVED);
  }

  async function getToken(clientId, form) {
    const reply = await send(`${ACCOUNTS}/api/token`, { method: "POST", body: new URLSearchParams({ client_id: clientId, ...form }) });
    if (reply.status === 400 || reply.status === 401) {
      await dropTokens();
      throw new Error(SIGN_IN_AGAIN);
    }
    if (!reply.ok) throw new Error("The Spotify sign-in has a problem now. Try again in some minutes.");
    const { access_token: token, expires_in: seconds, refresh_token: refresh = (await signedIn()).refresh } = await reply.json();
    await session.set({ [SIGNED_IN]: { token, expires: Date.now() + seconds * 1000 - TOKEN_SPARE_MS, refresh } });
    return token;
  }

  // A refresh token can work only once, so requests at the same time share one renewal.
  let renewing;
  const renew = () =>
    (renewing ??= (async () => {
      const [{ clientId }, { refresh }] = await Promise.all([saved(), signedIn()]);
      if (!refresh) throw new Error(SIGN_IN_AGAIN);
      return getToken(clientId, { grant_type: "refresh_token", refresh_token: refresh });
    })().finally(() => (renewing = undefined)));

  async function token() {
    const { token, expires } = await signedIn();
    return expires > Date.now() ? token : renew();
  }

  async function request(path, method = "GET", body) {
    let renewed = false;
    for (let turn = 0; turn < MAX_TRIES; turn++) {
      const reply = await send(path.startsWith(`${API}/`) ? path : API + path, {
        method,
        headers: { Authorization: `Bearer ${await token()}`, ...(body && { "Content-Type": "application/json" }) },
        body: body && JSON.stringify(body),
      });
      if (reply.ok) return method === "GET" ? reply.json() : undefined;
      if (reply.status === 401 && !renewed) {
        renewed = true;
        await renew();
      } else if (reply.status === 401) {
        await dropTokens();
        throw new Error(SIGN_IN_AGAIN);
      } else if (reply.status === 429) {
        const wait = Number(reply.headers.get("Retry-After")) || USUAL_WAIT_S;
        if (wait > LONGEST_WAIT_S) throw new Error(`Spotify asks you to wait ${Math.ceil(wait / 60)} min. Try again after that.`);
        await pause(wait * 1000);
      } else if (reply.status >= 500 && method === "GET") {
        // A second try of a change can add a song two times, so only a read gets one.
        await pause(turn * 1000);
      } else if (reply.status === 403) {
        throw new Error("Spotify refused this. The owner of the Client ID needs Premium, and your account must be on the user list of that app.");
      } else if (reply.status === 400 || reply.status === 404) {
        throw Object.assign(new Error("Spotify did not accept this request. Check the playlist again."), { refused: true });
      } else {
        throw new Error(`Spotify answered with error ${reply.status}. Try again in some minutes.`);
      }
    }
    throw new Error("Spotify is busy. Try again in some minutes.");
  }

  let me;
  const userId = async () => (me ??= (await request("/me")).id);
  const itemsOf = (playlistId) => `/playlists/${encodeURIComponent(playlistId)}/items`;

  function trackOf(entry) {
    const song = entry?.item ?? entry?.track;
    const isSong = song?.type === "track" && !entry.is_local;
    return {
      id: song?.linked_from?.uri ?? song?.uri ?? "",
      title: song?.name ?? "",
      link: song?.external_urls?.spotify,
      artists: isSong ? song.artists.map(({ id, name }) => ({ id: id ?? "", name })) : [],
    };
  }

  return {
    async state() {
      const [{ clientId = "" }, { refresh }] = await Promise.all([saved(), signedIn()]);
      return { ready: Boolean(refresh), clientId, redirect };
    },
    async signIn(clientId) {
      if (!CLIENT_ID.test(clientId)) throw new Error("A Client ID has 32 characters: digits and the letters a to f. Copy it again.");
      const verifier = randomText(VERIFIER_BYTES);
      const state = randomText(STATE_BYTES);
      const challenge = base64Url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
      await local.set({ [SAVED]: { clientId } });
      const query = new URLSearchParams({
        client_id: clientId,
        response_type: "code",
        redirect_uri: redirect,
        state,
        scope: SCOPES,
        code_challenge_method: "S256",
        code_challenge: challenge,
      });
      const back = await authorize(`${ACCOUNTS}/authorize?${query}`).catch(() => undefined);
      if (!back) throw new Error("The sign-in did not finish. Check that the address in step 3 is in your Spotify app, then try again.");
      const answer = new URL(back).searchParams;
      if (answer.get("state") !== state) throw new Error("This sign-in is old. Start it again.");
      if (!answer.get("code")) throw new Error("Spotify did not give access. Start again and select Agree.");
      me = undefined;
      await getToken(clientId, { grant_type: "authorization_code", code: answer.get("code"), redirect_uri: redirect, code_verifier: verifier });
    },
    signOut,
    async playlists() {
      const mine = await userId();
      const found = [];
      for (let path = "/me/playlists?limit=50"; path; ) {
        const page = await request(path);
        found.push(...page.items.filter((one) => one?.owner.id === mine).map((one) => ({ id: one.id, title: one.name, link: one.external_urls?.spotify })));
        path = page.next;
        if (path) await pause(PAGE_GAP_MS);
      }
      return found;
    },
    async tracks(playlistId, more) {
      await pause(PAGE_GAP_MS);
      const [page, list, mine] = await Promise.all([
        request(more ?? `${itemsOf(playlistId)}?limit=100`),
        more ? undefined : request(`/playlists/${encodeURIComponent(playlistId)}?fields=name,owner(id),external_urls`),
        more ? undefined : userId(),
      ]);
      return { ...(list && { title: list.name, link: list.external_urls?.spotify, owned: list.owner.id === mine, byPosition: true }), tracks: page.items.map(trackOf), more: page.next ?? undefined };
    },
    remove: (playlistId, tracks) => request(itemsOf(playlistId), "DELETE", { items: tracks.map(({ id }) => ({ uri: id })) }),
    insert: (playlistId, ids, position) => request(itemsOf(playlistId), "POST", { uris: ids, position }),
  };
}
