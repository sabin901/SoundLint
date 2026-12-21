# SoundLint

Live demo: [https://soundlint.vercel.app/](https://soundlint.vercel.app/)

SoundLint checks the audio route used by this page, helps compare left and right playback, and applies a 10-band EQ to a shared Chrome music tab, local audio and selected test signals. Use desktop Chrome on localhost or HTTPS.

## Run locally

With Node.js 20 or later, run `npm start` and open [SoundLint](http://localhost:4173). The compiled files are included. The server listens on the local loopback interface.

1. Pair your headset in system settings. In **Device setup**, choose **Allow mic and show names** if Chrome hides device labels. This runs a brief microphone check and releases the input.
2. In **Diagnostics**, select the output where supported. Otherwise use your system default. **Run checks** checks playback. **Test microphone** also samples the input, so use a quiet room.
3. Start at low volume. Compare **Left**, **Right**, and **Phase** with EQ bypassed automatically. Record what you hear in the fault finder. Its assessment is a troubleshooting suggestion. Only the checks and observations you provide are available to it.
4. In **Equalizer**, choose a source from the table. Try bypass and reset to compare.

| Music source | How to adjust it |
| --- | --- |
| YouTube or another desktop Chrome tab | Choose **Connect music tab**, select the tab and enable **Share tab audio**. Chrome requests video too. The page disables the video track, routes audio locally through Web Audio and releases both tracks when you leave Equalizer. Protected streams may be silent. |
| Local files on desktop or mobile | Choose **Load Audio File** and play a browser-supported track. |
| Apple Music on iPhone | Use **Settings → Apps → Music → EQ** in [Apple's iPhone guide](https://support.apple.com/guide/iphone/iph5643d2c85/ios). |
| Other native apps | Use their own EQ or a system audio tool. A website can only filter audio it receives. |

## A reproducible routing problem

In a single-headset field trial, Chrome still reported 48 kHz stereo during five readings where Core Audio showed 24 kHz mono. Three readings with the microphone active in a different tab scored 100. Changing to the laptop microphone restored stereo and the listener reported that right-side static cleared.

The local Mac server now reads the default output format using system_profiler while the probe is active. It returns rate, channels and an optional AirPods family hint. A browser-only deployment or explicit output selection falls back to Web Audio. The regression test feeds the observed 24 kHz mono format into the new rules, which score 40 before other deductions. This tests the rules against a known scenario. A live call-mode retest and comparisons across multiple devices are still needed.

See [scoring rules and measurement limitations](docs/audio-evaluation.md).

## Reading results

The route score requires a named output, a running audio context with a sample rate, and a channel count. Coverage counts the route label, sample rate, configured channels, input/output comparison, latency, mic signal, and clock drift. Unavailable checks remain unmeasured. Even 100 points with partial coverage leaves some checks open. History keeps the latest 50 scored runs. The trend uses the current route, rule version, and latest probe count.

Check the format source before comparing results. A shared input and output can suggest a call-mode switch. The app cannot verify the active codec, physical speaker condition, Bluetooth packet loss, ear sensors, or proprietary AirPods battery and noise controls. **Scan Bluetooth LE** shows standard battery and device information for the accessory picked separately. This reading never changes the audio score.

AutoEq imports accept numbered Equalizer APO parametric filters and a preamp in text files up to 64 KB. Gains are combined at the nearest of ten fixed frequencies and rounded to 0.1 dB. The app reports unsupported lines and out-of-range gains. Filter widths and shapes can differ from the original. APO exports contain band settings and preamp. Saved app presets also retain balance.

## Storage and deployment

Audio stays in the browser. In local server mode the page sends measurements and device labels to the local API. Presets and history are stored in `data/` and shared by browsers using that server. Exported reports can include device names and manual observations.

For static hosting, publish only `public/` at the site root over HTTPS. Static mode uses browser localStorage. The service worker refreshes the app online and keeps a cached copy for offline use. Server and browser stores remain separate.

## Shared reviews

Open **Reviews**, join with a nickname, enter a model, rate it and publish. Guest sign-up remembers an unverified display name in the browser. Signing out clears the name and leaves existing posts visible. The latest 200 posts are shared on that server. Audio and diagnostic reports are excluded.

- Local Node mode saves posts to the ignored file `data/reviews.json`. This server is loopback only.
- For Vercel, deploy the full repository including `api/reviews.js`. Connect Upstash for Redis through the Vercel Marketplace with the default `KV_REST_API_URL` and `KV_REST_API_TOKEN` names, or manually set server environment variables `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` for an [Upstash Redis database](https://upstash.com/docs/redis/features/restapi) and redeploy. The function uses the list `idiagnose:reviews` and a five-post limit per IP per minute. Do not put tokens in the frontend. Test publishing and reading from two different browsers after deployment.
- Static files alone support offline audio checks. Shared publication requires the API. Guests can choose duplicate names. Each author gets a private removal receipt in tab storage until sign-out or tab close. Readers can report posts. Reports enter a private queue and do not hide content automatically.

### Review moderation

Only trusted operators with the Redis write credentials should run these commands. Set the same Redis environment variables in a private shell. Never paste credentials into the site or commit them. Run `node scripts/moderate.mjs` to list reported posts, then `node scripts/moderate.mjs dismiss ID` to clear a report or `node scripts/moderate.mjs remove ID` to permanently remove that review. Replace ID with the exact review ID. Check the queue regularly. Up to 200 distinct reports are retained. The local loopback server instead flags reported entries in `data/reviews.json`.

## Development

Run `npm ci` to install the locked development dependencies. Edit `frontend/app.ts` and `src/engine.mjs`, then rebuild the public files.

- `npm run typecheck` checks the TypeScript frontend.
- `npm run build` checks types, copies the engine, and compiles the frontend.
- `npm test` runs engine and local API tests.
- `npm run test:browser` builds and runs Chrome tests using Playwright Core. It requires an installed Google Chrome. Tests use temporary storage, simulated devices, and real Web Audio nodes with muted output.

## Listening test and scoring

Open **Listening test** to compare a familiar track or record a six-second voice sample. The player bypasses the page EQ. A recording stays in memory and is replaced when you load another clip. Export your ratings before changing device or profile. The JSON contains ratings and labels only, without audio.

The listening result averages five personal ratings per group. For a headset, playback and microphone groups each count for half. It stays separate from the browser session score. See [the formula, worked examples, standards and validation plan](docs/audio-evaluation.md). The listening UI lives in `frontend/listening.ts`.
