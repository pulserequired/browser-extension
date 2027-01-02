import { startPage } from "../../core/page.js";
import { spaced } from "../../core/settle.js";
import { artistOfHeader, artistsOf, findAll, firstItems, nextItems, readHeader, readPlaylists, readTracks } from "./data.js";

const REMEMBERED_TRACKS = 200;
const PLAYLIST_GAP_MS = 1000; // between requests of the playlist cleaner
const REFUSED = 400; // the HTTP status for a request that changed nothing
const KEPT_PAGES = new Set(["playlist", "browse", "library", "history"]);

const PLAYING = 1;
const BUFFERING = 3;

const HEADERS = ["ytmusic-immersive-header-renderer", "ytmusic-visual-header-renderer"];
// The site gives some visitors the first bar and some the second. Only the page element holds the song of the second.
const BARS = "ytmusic-player-bar, ytmusic-miniplayer";
const TITLES = ["ytmusic-player-bar yt-formatted-string.title", "ytmusic-miniplayer .ytmusicTrackInfoTitle > span", ...HEADERS.map((header) => `${header} yt-formatted-string.title`)].join();

const player = () => document.querySelector("#movie_player");
const adShows = () => player()?.classList.contains("ad-showing");

function dataOf(row) {
  const bar = row.closest(BARS);
  if (!bar) return (row.closest(HEADERS.join()) ?? row).data;
  return adShows() ? undefined : (bar.currentItem ?? document.querySelector("ytmusic-player-page")?.currentItem); // in an ad, the bar shows the ad but keeps the song
}

// Starts the first song of the queue that is not marked, so that the AI songs before it get no play.
function playNext() {
  const queue = [...document.querySelectorAll("ytmusic-player-queue-item")].filter((item) => item.data?.videoId);
  const waiting = queue.slice(queue.findIndex((item) => item.selected) + 1);
  const wanted = waiting.findIndex((item) => item.dataset.pulseRequiredVerdict !== "listed");
  const button = wanted > 0 && waiting[wanted].querySelector("ytmusic-play-button-renderer");
  if (button) button.click();
  else player().nextVideo();
}

// The site's own network object adds the sign-in to each request, so this code never reads cookies.
async function request(path, body) {
  const network = document.querySelector("ytmusic-app")?.networkManager;
  if (!network) throw new Error("YouTube Music is not ready. Reload the page and try again.");
  try {
    return await network.fetch(path, body);
  } catch (reply) {
    // The network object rejects with the reply of the server, which is not an Error.
    const { code, message = "no connection" } = reply?.error ?? {};
    throw Object.assign(new Error(`YouTube Music did not do this: ${message}`), { refused: code === REFUSED });
  }
}

const playlistRequest = spaced(request, PLAYLIST_GAP_MS);

const looked = new Map();
async function artistsPlaying(id) {
  for (const item of document.querySelectorAll("ytmusic-player-queue-item")) {
    if (item.data?.videoId === id) return artistsOf(item.data);
  }
  if (!looked.has(id)) {
    const reply = await request("/next", { videoId: id });
    const item = [...findAll(reply, "playlistPanelVideoRenderer")].find((found) => found.videoId === id);
    if (looked.size >= REMEMBERED_TRACKS) looked.delete(looked.keys().next().value);
    looked.set(id, item ? artistsOf(item) : []);
  }
  return looked.get(id);
}

// A page about one artist, album or playlist, or the user's own library, keeps its rows.
function mayHide(row, artists) {
  if (row.matches(TITLES) || row.closest("ytmusic-player-queue, ytmusic-playlist-shelf-renderer")) return false;
  const [, kind, id] = location.pathname.split("/");
  if (KEPT_PAGES.has(kind) || kind.startsWith("@")) return false;
  return !(kind === "channel" && artists.some((artist) => artist.id === id));
}

async function edit(playlistId, actions) {
  const reply = await playlistRequest("/browse/edit_playlist", { playlistId, actions });
  if (reply?.status === "STATUS_SUCCEEDED") return reply.playlistEditResults ?? [];
  throw Object.assign(new Error("YouTube Music refused the change to the playlist."), { refused: Boolean(reply?.status) });
}

const playlists = {
  async playlists() {
    let page = readPlaylists(await playlistRequest("/browse", { browseId: "FEmusic_liked_playlists" }));
    const found = [...page.playlists];
    while (page.more) {
      page = readPlaylists(await playlistRequest("/browse", { continuation: page.more }));
      found.push(...page.playlists);
    }
    return found;
  },
  async tracks(playlistId, more) {
    if (more) return readTracks(nextItems(await playlistRequest("/browse", { continuation: more })));
    const reply = await playlistRequest("/browse", { browseId: `VL${playlistId}` });
    return { ...readHeader(reply), ...readTracks(firstItems(reply)) };
  },
  remove: (playlistId, tracks) =>
    edit(
      playlistId,
      tracks.map(({ entry, id }) => ({ action: "ACTION_REMOVE_VIDEO", setVideoId: entry, removedVideoId: id })),
    ),
  async add(playlistId, ids) {
    // DEDUPE_OPTION_SKIP turns off the check that refuses a song that the playlist already has.
    const results = await edit(
      playlistId,
      ids.map((id) => ({ action: "ACTION_ADD_VIDEO", addedVideoId: id, dedupeOption: "DEDUPE_OPTION_SKIP" })),
    );
    return results.map((result) => result.playlistEditVideoAddedResultData?.setVideoId).filter(Boolean);
  },
  // Without a successor, the track moves to the end.
  move: (playlistId, moves) =>
    edit(
      playlistId,
      moves.map(({ entry, before }) => ({
        action: "ACTION_MOVE_VIDEO_BEFORE",
        setVideoId: entry,
        ...(before && { movedSetVideoIdSuccessor: before }),
      })),
    ),
};

startPage({
  rows: `ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer, ytmusic-card-shelf-renderer, ytmusic-player-queue-item, ${TITLES}`,
  titles: TITLES,
  dataOf,
  artistsOf: (data) => (data.subscriptionButton ? artistOfHeader(data) : artistsOf(data)),
  mayHide,
  player: {
    watch: (look) => ["loadeddata", "playing"].forEach((event) => document.addEventListener(event, look, true)),
    // During an ad, "next" would act on the ad or on the song that waits.
    currentId: () => (adShows() ? undefined : player()?.getVideoData?.()?.video_id),
    isPlaying: () => [PLAYING, BUFFERING].includes(player()?.getPlayerState?.()),
    artists: artistsPlaying,
    next: playNext,
    pause: () => player().pauseVideo(),
  },
  playlists,
});
