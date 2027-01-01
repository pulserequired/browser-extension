export default {
  id: "spotify",
  service: "Spotify",
  home: "https://open.spotify.com/",
  look: { scheme: "dark", playerHeight: "88px" },
  hasAccount: true,
  cleaner: {
    warning: "A tool that changes playlists can break the rules of Spotify, and Spotify can limit your account.",
    undoDays: 5, // Spotify wants its data deleted this soon after a disconnect
  },
};
