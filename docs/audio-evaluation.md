# Evaluating speakers, headphones and microphones with SoundLint

## What the scores answer

Use **Overview → How it works** to find problems with a browser playback session. Use **Listening test** to rate the sound of a particular setup. The two numbers stay separate. A perfectly configured browser can play through a damaged driver. An excellent mono loudspeaker can lose points in a check aimed at stereo playback.

The published standard scopes and research abstracts reviewed here describe measurement procedures, listening protocols and specific predictors of preference. I found no single accepted 0–100 grade that combines room speakers, in-ear monitors, headsets and microphones. These are product rules for SoundLint. They have not been validated as a predictor of customer preference, device lifespan or repair needs.

## Rubric and comparison method

1. Choose the correct output in system settings or Diagnostics. Confirm the input independently before a call test. The six-second recorder uses the system input and shows the label that the browser supplies. Selecting a headset for playback does not establish that its microphone is in use.
2. Pick Loudspeaker, Headphones, Earphones / AirPods, Headset with microphone, Earbuds with microphone or Microphone. Change the selection if a device name is ambiguous. AirPods Max belong with over-ear headphones. An open-fit earbud should be judged for consistency in normal use, without requiring a sealed fit.
3. Use the same familiar vocal, bass and percussion passage at a matched comfortable level. Leave room, seat, EQ, spatial processing and noise cancellation unchanged across comparisons. For the coverage check, move to the same second seat each time. For an ear-worn device, reseat it twice. The reference player bypasses the page EQ. System and device processing may remain active.
4. For microphones, record the same phrase in a quiet room and repeat with realistic background noise. Keep direction and distance fixed before deliberately testing movement. Replay on the same known output. Save observations before replacing the clip. Local playback cannot reproduce everything a meeting app or cellular network does.
5. Score each criterion from 1 (poor) through 3 (acceptable) to 5 (excellent). Leave an untested item blank. Export each finished assessment before changing device or profile. Audio stays in the tab. The JSON lists device labels when available, criterion ratings, converted points, subtotals and the method. It does not contain audio.

| Profile | Five equally weighted questions |
|---|---|
| Speaker | Are voices natural? Can you distinguish bass notes? Is playback free of rattles? Does tone stay consistent off axis? Do transients stay clear without pumping? |
| Headphones | Tonal balance, bass definition, clean playback, left/right image, consistency after reseating the cups |
| Earphones and AirPods | Tonal balance, bass definition, clean playback, left/right image, stability after refitting the buds and moving the jaw |
| Microphones | Word clarity, natural voice tone, background control, absence of pops or dropouts, consistent pickup with movement |
| Headsets and earbuds with mics | Choose the appropriate playback group and add the complete microphone group |

### Personal listening score

For each rating r, the point value is 25 × (r − 1). This maps 1, 2, 3, 4 and 5 to 0, 25, 50, 75 and 100. Average the five point values. For a headset or earbuds with mic, average the two group scores. An incomplete group has no score and cannot produce a combined score.

For playback ratings of 5, 4, 4, 3 and 4, the total is (100 + 75 + 75 + 50 + 75) / 5 = **75**. For a mic rated 3 across all five criteria, the result is **50**. The headset result is (75 + 50) / 2 = **62.5**. One rating step moves a standalone score by 5 points or a combined score by 2.5 points. Inspect the subscores first. For a call, poor speech clarity can outweigh good bass.

Equal weighting is a transparent starting assumption because we have no listener dataset from which to estimate weights. Treating the five ordered categories as evenly spaced is also an assumption. A 75 means an average rating of 4 out of 5. It does not mean 75% acoustic accuracy. Do not rank products across listeners or treat small score differences as significant until repeatability has been measured.

### Route score

Start at 100, subtract each applicable deduction below, and stop at zero. The engine requires an output label, browser sample rate and configured channel count. When the local macOS server can read the default output, use its sample rate and channels for these two checks. Otherwise use the browser graph and label the physical format unverified. Coverage lists how many of seven checks were available. Missing optional evidence leaves the score unchanged. A higher score at lower coverage may simply reflect fewer tests.

| Condition | Deduction | Interpretation |
|---|---:|---|
| Sample rate below 44.1 kHz | 35 | Check playback configuration. Sample rate alone cannot establish a Bluetooth codec. |
| One configured output channel | 25 | Stereo test limitation. Mono may be intentional. |
| Active mic appears to share a headset | 20 | Possible call-mode switch. Waive this deduction when the measured output is below 44.1 kHz or mono, regardless of format source. |
| Reported output latency over 250 ms | 10 | Possible problem for interactive use. [MDN describes output latency as an estimate](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/outputLatency). |
| Maximum audio clock drift over 25 ms twice | 10 | Allow 200 ms for startup. Retry an elevated window and mark a transient spike unmeasured. |
| More than five clipped samples, a detected tonal peak above 18 dB over the median, DC offset above 0.03, or hum above −40 dBFS | 10 once | Inspect the input, room and signal processing. A short sample cannot isolate the cause. |
| Otherwise, mic level above −35 dBFS | 5 | Speech during a quiet-room test can trigger this warning. |

A 48 kHz stereo run with 280 ms reported latency and repeated 32 ms clock drift, with no other flags, scores **80**. The thresholds and penalties are local heuristics. The mic and sample-rate conditions can reflect the same underlying mode switch. This is why the number should never be read as a probability of failure. The seventh coverage check is the output identity. Without it the score is withheld. A BLE scan stays independent because the selected accessory can differ from the playback route.

## What a formal evaluation would add

| Equipment | What matters beyond the rubric | Evidence and measurement basis |
|---|---|---|
| Residential speakers | Smooth frequency response, bass extension, consistent off-axis response, directivity, maximum clean output, compression, distortion and cabinet resonances. Measure across angles and levels. Repeat room checks separately. | [ANSI/CTA-2034-B](https://www.cta.tech/standards/ansicta-2034-b/) covers residential speaker response, directivity and output capability. [IEC 60268-21](https://webstore.iec.ch/en/publication/28687) covers acoustic output measurement. [RTINGS speaker dynamics](https://www.rtings.com/speaker/tests/sound/dynamics) illustrates output and compression testing. |
| Portable and smart speakers | Check coverage around the enclosure, bass changes with volume, limiter behavior, battery runtime, latency, reliability and stereo pairing. Treat convenience and acoustics separately. | The broader [IEC 60268-21 scope](https://webstore.iec.ch/en/publication/28687) includes portable audio systems. A room microphone also captures placement and reflections. |
| Headphones and earphones | Response against a declared target, left/right matching, distortion at specified levels, fit variation, leakage, isolation and comfort. Repeat the fit before interpreting bass. | [IEC 60268-7](https://webstore.iec.ch/en/publication/86573) covers ear-worn playback. [IEC 60318-4](https://webstore.iec.ch/en/publication/1445) describes an ear simulator for inserts. [RTINGS fit consistency](https://www.rtings.com/headphones/tests/sound-quality/frequency-response-consistency) explains why placement matters. |
| Noise-cancelling devices | Attenuation versus frequency, passive seal, transparency, wind response and artifacts. Compare modes under repeatable ambient sound. Excluded from the common score so devices without ANC remain usable. | [IEC 60268-24](https://webstore.iec.ch/en/publication/67683) addresses noise cancellation separately. [RTINGS isolation tests](https://www.rtings.com/headphones/tests/isolation) include different noise environments. |
| Standalone and headset microphones | Sensitivity, frequency response, directionality, equivalent self-noise, overload, dynamic range, speech clarity, suppression artifacts, plosives and background rejection. A laptop recording cannot determine absolute self-noise without controlled sound and gain. | [IEC 60268-4](https://webstore.iec.ch/en/publication/32039) covers microphone characteristics. [ITU-T P.835](https://www.itu.int/itu-t/recommendations/rec.aspx?rec=p.835) separates speech, background and overall judgments. [ITU-T P.58](https://www.itu.int/itu-t/recommendations/rec.aspx?rec=P.58) specifies a telephony head and torso simulator. |
| Wireless headsets | Repeat playback with the mic idle and active. Check call intelligibility, stability, latency, echo and dropouts across hosts. Keep battery, wear comfort, controls and repairability separate from sound quality. | [RTINGS microphone methodology](https://www.rtings.com/headphones/tests/microphone/) distinguishes quiet recording from performance in noise. [MDN output routing](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/setSinkId) describes the API used to direct in-page audio. |

### Why the app does not claim a laboratory grade

[Olive's loudspeaker preference model](https://aes.org/publications/elibrary-page/?id=12847) used anechoic measurements and was tested across 70 loudspeakers in 19 listening tests. A browser spectrum of a digital music file cannot supply those inputs. [A 2025 AES in-ear study](https://aes.org/publications/elibrary-page/?id=22928) found four listener preference groups among 36 mostly trained listeners. A preferred tonal target does not fit every listener. [ITU-R BS.1116](https://www.itu.int/dms_pubrec/itu-r/rec/bs/R-REC-BS.1116-3-201502-I%21%21PDF-E.pdf) describes controlled listening for subtle differences. The app has no blinded panel, calibrated fixture or controlled reference level.

## Product evaluation and next experiments

**Strongest use case** — Someone gets muffled audio on calls. Check the output and input, try the alternate microphone, replay a voice sample, then compare the same scenario. A second useful case is isolating a channel imbalance after changing ear tips. Compared with a [standalone listening-test collection](https://www.audiocheck.net/soundtests_headphones.php), the distinctive workflow is combining listening, route evidence, guided troubleshooting, a local equalizer and exportable results. This is a product assessment, not observed customer demand.

**Weakest use case** — Ranking products before purchase or deciding that a driver needs replacement. Room acoustics, source material, device processing, hearing, and fit can all change the answer. The app cannot read proprietary battery wear, directly diagnose ANC circuitry or certify repair needs.

**Recommended validation order**

1. Run the same checks on a wired reference, a mono speaker, a stereo pair, open and sealed earbuds, a Bluetooth headset, and a separate USB mic. Check output switches, unplugging, permission denial and call-mode transitions. Log false alarms, missed problems and wrong-device labels.
2. Have listeners repeat comparisons in randomized order at matched levels without seeing previous ratings. Report within-listener score differences and agreement on which device wins. Keep the ratings personal until the differences exceed expected repeat variation.
3. Compare a small set of units against calibrated measurements. Use a reference mic for speakers, a suitable ear fixture for headphones and a controlled speech source for mics. If measurement data is added later, label its model, firmware, fixture, level, uncertainty and source.
4. Run a usability pilot with users who have actual routing or channel problems. Measure successful fixes, time to a correct next step, incorrect hardware conclusions, and whether users can explain the difference between the two scores. Compare against system settings and a listening-test page. Refine or remove deductions that create more confusion than useful actions.
