// Acts like the Spotify servers with one playlist. It has no imports, so it can also run in the browser.
export function fakeSpotify(songs, artistOf = (id) => ({ id: `${id}-artist`, name: id })) {
  const PAGE = 100;
  const queue = [];
  let token = 0;
  let refresh = 0;
  const server = {
    songs,
    renewals: 0,
    refuse: new Set(),
    loseNextReply: false,
    answerNext: (...statuses) => queue.push(...statuses),
    authorize(url) {
      const asked = new URL(url).searchParams;
      return `${asked.get("redirect_uri")}?code=good&state=${asked.get("state")}`;
    },
    async fetch(url, { method = "GET", headers = {}, body } = {}) {
      const { pathname, searchParams } = new URL(url);
      const linked = (kind, id) => ({ external_urls: { spotify: `https://open.spotify.com/${kind}/${id}` } });
      const reply = (status, value) => new Response(value === undefined ? null : JSON.stringify(value), { status, headers: { "Retry-After": "2" } });
      if (pathname === "/api/token") {
        if (body.get("grant_type") === "refresh_token") {
          if (body.get("refresh_token") !== `r${refresh}`) return reply(400, {});
          server.renewals++;
        }
        return reply(200, { access_token: `t${++token}`, expires_in: 3600, refresh_token: `r${++refresh}` });
      }
      if (queue.length) return reply(queue.shift(), {});
      if (headers.Authorization !== `Bearer t${token}`) return reply(401, {});
      if (pathname === "/v1/me") return reply(200, { id: "me" });
      if (pathname === "/v1/me/playlists") return reply(200, { items: [{ id: "p", name: "Mix", owner: { id: "me" }, ...linked("playlist", "p") }, null, { id: "q", name: "Other", owner: { id: "you" } }], next: null });
      if (pathname === "/v1/playlists/p") return reply(200, { name: "Mix", owner: { id: "me" }, ...linked("playlist", "p") });
      if (method === "GET") {
        const from = Number(searchParams.get("offset") ?? 0);
        const items = server.songs.slice(from, from + PAGE).map((id) => ({ item: { type: "track", uri: id, name: `Song ${id}`, artists: [artistOf(id)], ...linked("track", id) } }));
        const next = from + PAGE < server.songs.length ? `https://api.spotify.com${pathname}?offset=${from + PAGE}` : null;
        return reply(200, { items, next });
      }
      const change = JSON.parse(body);
      if (method === "DELETE") {
        const gone = new Set(change.items.map(({ uri }) => uri));
        server.songs = server.songs.filter((id) => !gone.has(id));
      } else {
        if (change.uris.some((id) => server.refuse.has(id)) || change.position > server.songs.length) return reply(400, {});
        server.songs.splice(change.position, 0, ...change.uris);
      }
      if (server.loseNextReply) {
        server.loseNextReply = false;
        throw new TypeError("lost");
      }
      return reply(200, { snapshot_id: "s" });
    },
  };
  return server;
}
