# iDiagnose

iDiagnose checks the audio route used by this page, helps compare left and right playback, and applies a 10-band EQ to local audio and selected test signals. Use desktop Chrome on localhost or HTTPS.

## Run locally

With Node.js 20 or later, run `npm start` and open [iDiagnose](http://localhost:4173). The compiled files are included. The server listens on the local loopback interface.

1. Pair your headset in system settings. In **Device setup**, choose **Allow mic and show names** if Chrome hides device labels. This runs a brief microphone check and releases the input.
2. In **Diagnostics**, select the output where supported. Otherwise use your system default. **Run checks** checks playback. **Test microphone** also samples the input, so use a quiet room.
3. Start at low volume. Compare **Left**, **Right**, and **Phase** with EQ bypassed automatically. Record what you hear in the fault finder. Its assessment is a troubleshooting suggestion. Only the checks and observations you provide are available to it.
4. In **Equalizer**, load a local track or start pink noise. These sources and the sweep use the app EQ. Try bypass and reset to compare. Other apps are unaffected.

## Reading results

The session score requires a named output, a running audio context with a sample rate, and a channel count. Coverage counts the route label, sample rate, configured channels, input/output comparison, latency, mic signal, and clock drift. Unavailable checks remain unmeasured. Even 100 points with partial coverage leaves some checks open. History keeps the latest 50 scored runs. The trend uses the current route, rule version, and latest probe count.

Audio settings describe the browser signal. A shared input and output can suggest a call-mode switch. The app cannot verify the active codec, physical speaker condition, Bluetooth packet loss, ear sensors, or proprietary AirPods battery and noise controls. **Scan Bluetooth LE** shows standard battery and device information for the accessory picked separately. This reading never changes the audio score.

AutoEq imports accept numbered Equalizer APO parametric filters and a preamp in text files up to 64 KB. Gains are combined at the nearest of ten fixed frequencies and rounded to 0.1 dB. The app reports unsupported lines and out-of-range gains. Filter widths and shapes can differ from the original. APO exports contain band settings and preamp. Saved app presets also retain balance.

## Storage and deployment

Audio stays in the browser. In local server mode the page sends measurements and device labels to the local API. Presets and history are stored in `data/` and shared by browsers using that server. Exported reports can include device names and manual observations.

For static hosting, publish only `public/` at the site root over HTTPS. Static mode uses browser localStorage. The service worker refreshes the app online and keeps a cached copy for offline use. Server and browser stores remain separate.

## Development

Run `npm ci` to install the locked development dependencies. Edit `frontend/app.ts` and `src/engine.mjs`, then rebuild the public files.

- `npm run typecheck` checks the TypeScript frontend.
- `npm run build` checks types, copies the engine, and compiles the frontend.
- `npm test` runs engine and local API tests.
- `npm run test:browser` builds and runs Chrome tests using Playwright Core. It requires an installed Google Chrome. Tests use temporary storage, simulated devices, and real Web Audio nodes with muted output.

## Listening test and scoring

Open **Listening test** to compare a familiar track or record a six-second voice sample. The player bypasses the page EQ. A recording stays in memory and is replaced when you load another clip. Export your ratings before changing device or profile. The JSON contains ratings and labels only, without audio.

The listening result averages five personal ratings per group. For a headset, playback and microphone groups each count for half. It stays separate from the browser session score. See [the formula, worked examples, standards and validation plan](docs/audio-evaluation.md). The listening UI lives in `frontend/listening.ts`.
