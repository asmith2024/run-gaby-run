# Run Gaby Run

A small web music player for running: it plays your own music files as a playlist and lets you change the BPM without changing the pitch.

It is currently a **playback test page** for checking how audio behaves on an iPhone, especially with the screen locked or when opened from the Home Screen.

## Features

- Has three tabs: **Player**, **Playlists** and **Config**.
- Builds playlists from audio files on your device. They are not uploaded anywhere.
- Accepts every common audio format that the browser can play, such as MP3, FLAC, M4A and WAV.
- Lets you add, remove and reorder songs in a playlist, without interrupting the one that is playing. Songs added together are sorted by filename. To reorder, drag a song up or down: with a mouse, just drag it; on a touch screen, press and hold it first. With a keyboard, focus the song and use the up and down arrow keys.
- Shows the artist and title from each file's tags (ID3 or FLAC Vorbis comments), or from the filename (`Artist - Title.mp3`) if it has none.
- Lets you jump anywhere in a song with the slider, or skip 10 seconds back or ahead.
- Finds each song's BPM in the background after you add it, from the file's BPM tag or, if it has none, by estimating it from the audio. Estimates can be wrong, sometimes half or double. Untagged files over 15 minutes are not estimated.
- The BPM slider changes the current song, by up to 25% either way, with pitch preserved. The change is saved for that song in that playlist. Move the slider back to the middle to return to the song's own BPM.
- **Lock** matches every song in the playlist to the current BPM, including songs added later, until you turn it off. Moving the slider while locked changes the BPM for the whole playlist. Each song plays at that BPM, or at half or double it if that changes the song less. To always use the exact BPM, turn off **Allow half-speed BPM** in the **Config** tab. Songs with no known BPM play at normal speed.
- Moves to the next song automatically and stops at the end of the playlist.
- Supports play, pause, next and previous from the lock screen or headphones, where the browser allows it.
- Keeps an event log, in the **Config** tab, that survives the page being closed.

Playlists and copies of their songs are saved in the browser on that device, and stay there until you delete them in the **Playlists** tab. Deleting a playlist does not affect your original files. Clearing the browser's site data removes them, and the browser may also do so if the site goes unused or space runs low. FLAC files are usually several times larger than MP3s, so they fill that space sooner. A Home Screen app on iPhone has its own storage, so add your playlists there rather than in Safari.

## Getting started

You need [Node.js](https://nodejs.org/); the deploy workflow uses version 24.

```sh
npm ci
npm run dev
```

Then open the URL that Vite prints.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm test` | Run the unit tests |
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Serve the production build locally |

On Windows, if `npm test` fails with `Cannot read properties of undefined (reading 'config')`, check your terminal's current path. Vitest can fail when the drive letter is lowercase (`c:\`); `cd` to the same folder with an uppercase `C:\` and try again.

## Running with Docker

To test the production build locally without installing Node.js, use [Docker](https://docs.docker.com/get-started/get-docker/):

```sh
docker compose up --build
```

Then open <http://localhost:8080>. This runs the same install, test and build steps as the deploy workflow, then serves the result with nginx. Run the command again after changing the code; there is no live reload.

Press Ctrl+C to stop it, and run `docker compose down` to remove the container. If port 8080 is taken, change the first number under `ports` in `compose.yaml`.

To test from a phone on the same Wi-Fi, open `http://<your computer's IP address>:8080`. Your firewall may ask you to allow the connection.

## Testing on an iPhone

1. Open the deployed site in Safari. To use the development server instead, run `npm run dev -- --host` and open the network URL it prints, with the phone on the same Wi-Fi.
2. Optionally, use Share > Add to Home Screen and open it from there. The **Config** tab shows whether it is running as a browser tab or a Home Screen app.
3. In the **Playlists** tab, press **Add a Song** and choose some audio files. Then press play in the **Player** tab.
4. Drag the playback slider close to the end, then lock the phone to check that the next song starts.
5. Unlock it and read the **Config** tab. Events that happened while the page was hidden are marked `[hidden]`.

## How it works

The app is plain TypeScript built with Vite, with no runtime dependencies.

- `src/player.ts`: playlist, playback, speed and lock-screen controls
- `src/bpm.ts`: finds a song's BPM and works out its playback speed
- `src/metadata.ts`: reads artist, title and BPM from ID3 tags, FLAC tags or the filename
- `src/formats.ts`: the audio formats offered in the file picker
- `src/drag.ts`: dragging songs to reorder them
- `src/storage.ts`: saves playlists and songs in IndexedDB
- `src/main.ts`: tabs, playlists, the page's controls and the log
- `src/*.test.ts`: unit tests

Two choices in the player are deliberate:

- **A single `<audio>` element instead of Web Audio**, because iOS may suspend Web Audio when the screen locks.
- **No seek handlers for the lock screen**, because iOS would show ±10 second buttons in place of the track buttons.

## Deployment

Every push to `main` runs the tests, builds the site and deploys it to GitHub Pages through `.github/workflows/deploy.yml`. The workflow can also be started manually from the Actions tab. In the repository settings, the Pages source must be set to **GitHub Actions**.
