export default {
  id: "youtube-music",
  service: "YouTube Music",
  home: "https://music.youtube.com/",
  look: { scheme: "dark", playerHeight: "72px" },
  cleaner: {
    warning: "A tool that changes playlists can break the rules of YouTube, and Google can suspend your whole Google account.",
    consent: [
      "This is the part of the extension with the highest risk for your account.",
      "It uses your Google sign-in to read and change your playlists, with requests that YouTube does not offer to other tools.",
      "The rules of YouTube do not permit this. Google can suspend or close your whole Google account, not only YouTube Music.",
    ],
  },
};
