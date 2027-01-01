// Runs in the page. Answers its playlist requests from memory. All other requests go to the site.
export function fakeAccount({ ai, human }) {
  const network = document.querySelector("ytmusic-app").networkManager;
  const real = network.fetch.bind(network);
  let made = 0;
  const song = (id, ...artists) => ({ id, entry: `e${++made}`, artists });
  const songs = [song(ai.song, ai), song(human.song, human), song("duet0000000", ai, human), song(ai.song, ai)];
  window.fakeSongs = songs;
  const requests = [];
  window.fakeRequests = requests;

  const text = (value, navigationEndpoint) => ({ runs: [{ text: value, navigationEndpoint }] });
  const browse = (browseId) => ({ browseEndpoint: { browseId } });
  const artistLink = ({ artist, name }) => ({
    text: name,
    navigationEndpoint: {
      browseEndpoint: { browseId: artist, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: "MUSIC_PAGE_TYPE_ARTIST" } } },
    },
  });
  const column = (value) => ({ musicResponsiveListItemFlexColumnRenderer: { text: value } });
  const row = ({ id, entry, artists }) => ({
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId: id, playlistSetVideoId: entry },
      flexColumns: [column(text(`Song ${id}`)), column({ runs: artists.map(artistLink) })],
    },
  });
  const library = {
    musicTwoRowItemRenderer: {
      title: text("Mix", browse("VLPLfake")),
      menu: { items: [{ menuNavigationItemRenderer: { navigationEndpoint: { playlistEditorEndpoint: { playlistId: "PLfake" } } } }] },
    },
  };
  const header = { musicEditablePlaylistDetailHeaderRenderer: { musicResponsiveHeaderRenderer: { title: text("Mix") } } };

  const edit = ({ action, setVideoId, addedVideoId, movedSetVideoIdSuccessor }) => {
    const at = (entry) => songs.findIndex((one) => one.entry === entry);
    if (action === "ACTION_REMOVE_VIDEO") songs.splice(at(setVideoId), 1);
    if (action === "ACTION_ADD_VIDEO") {
      songs.push(song(addedVideoId, ai));
      return [{ playlistEditVideoAddedResultData: { videoId: addedVideoId, setVideoId: songs.at(-1).entry } }];
    }
    if (action === "ACTION_MOVE_VIDEO_BEFORE") {
      const [moved] = songs.splice(at(setVideoId), 1);
      songs.splice(movedSetVideoIdSuccessor ? at(movedSetVideoIdSuccessor) : songs.length, 0, moved);
    }
    return [];
  };

  network.fetch = async (path, body) => {
    if (path.startsWith("/browse")) requests.push(performance.now());
    if (body.browseId === "FEmusic_liked_playlists") return { items: [library] };
    if (body.browseId === "VLPLfake") return { header, musicPlaylistShelfRenderer: { contents: songs.map(row) } };
    if (path === "/browse/edit_playlist") return { status: "STATUS_SUCCEEDED", playlistEditResults: body.actions.flatMap(edit) };
    return real(path, body);
  };
}
