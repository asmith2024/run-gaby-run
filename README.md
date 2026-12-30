# Run Gaby Run

A small web music player for running: it plays your own MP3s as a playlist and lets you change the tempo without changing the pitch.

It is currently a **playback test page** for checking how audio behaves on an iPhone, especially with the screen locked or when opened from the Home Screen.

## Features

- Plays MP3s chosen from your device, sorted by filename. They are not uploaded anywhere.
- Adjusts tempo from -15% to +15% with pitch preserved.
- Moves to the next song automatically and stops at the end of the playlist.
- Supports play, pause, next and previous from the lock screen or headphones, where the browser allows it.
- Keeps an on-page event log that survives the page being closed.

Songs are not saved, so you need to choose them again after a reload.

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

## Testing on an iPhone

1. Open the deployed site in Safari. To use the development server instead, run `npm run dev -- --host` and open the network URL it prints, with the phone on the same Wi-Fi.
2. Optionally, use Share > Add to Home Screen and open it from there. The page shows whether it is running as a browser tab or a Home Screen app.
3. Choose some MP3s and press **Play**.
4. Press **Jump to last 20 seconds**, then lock the phone to check that the next song starts.
5. Unlock it and read the log. Events that happened while the page was hidden are marked `[hidden]`.

## How it works

The app is plain TypeScript built with Vite, with no runtime dependencies.

- `src/player.ts`: playlist, playback, tempo and lock-screen controls
- `src/main.ts`: connects the page to the player and writes the log
- `src/player.test.ts`: tests for moving through the playlist

Two choices in the player are deliberate:

- **A single `<audio>` element instead of Web Audio**, because iOS may suspend Web Audio when the screen locks.
- **No seek handlers for the lock screen**, because iOS would show ±10 second buttons in place of the track buttons.

## Deployment

Every push to `main` runs the tests, builds the site and deploys it to GitHub Pages through `.github/workflows/deploy.yml`. The workflow can also be started manually from the Actions tab. In the repository settings, the Pages source must be set to **GitHub Actions**.
