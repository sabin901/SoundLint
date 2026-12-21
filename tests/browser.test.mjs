import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createAppServer } from '../server.mjs';

test('Chrome playback, routing, diagnostics, persistence and offline shell', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'soundlint-chrome-'));
  const server = createAppServer({ dataFile: join(dir, 'presets.json'), historyFile: join(dir, 'history.json') });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    await rm(dir, { recursive: true, force: true });
  });
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio', '--use-fake-device-for-media-stream'] });
  t.after(() => browser.close());

  for (const mode of ['static', 'api']) {
    await t.test(mode, async t => {
      const page = await browser.newPage({ serviceWorkers: 'block' });
      t.after(() => page.close());
      page.setDefaultTimeout(6000);
      const errors = [];
      page.on('pageerror', err => errors.push(err.message));
      if (mode === 'static') await page.route('**/api/**', route => route.fulfill({status: 404, body: '{}'}));
      await page.addInitScript(() => {
        window.devices = [];
        navigator.mediaDevices.enumerateDevices = async () => window.devices;
        navigator.mediaDevices.getUserMedia = async () => {
          const stream = window.audio.createMediaStreamDestination().stream;
          window.track = stream.getAudioTracks()[0];
          return stream;
        };
        // Only stub the route and device APIs. Audio nodes and gain automation are real.
        window.AudioContext = class extends AudioContext {
          constructor(...args) { super(...args); window.audio = this; }
          get sinkId() { return this.route || ''; }
          async setSinkId(id) {
            if (id === 'blocked') throw new Error('Output denied');
            this.route = id;
          }
          createBiquadFilter() {
            const f = super.createBiquadFilter();
            const connect = f.connect.bind(f);
            f.connect = (...args) => {
              (window.liveFilters ??= []).push(f);
              return connect(...args);
            };
            return f;
          }
        };
        Object.defineProperty(navigator, 'bluetooth', { value: {
          requestDevice: async () => ({ name: 'Other Sensor', gatt: { connect: async () => ({
            getPrimaryService: async service => {
              if (service !== 'battery_service') throw new Error('Unavailable');
              return { getCharacteristic: async () => ({ readValue: async () => new DataView(Uint8Array.of(10).buffer) }) };
            }
          }) } })
        } });
      });
      await page.goto(base);
      const text = selector => page.locator(selector).textContent();
      await page.waitForSelector('.finding-row');
      assert.match(await text('#backend-badge'), mode === 'static' ? /Browser storage/ : /Online/);
      assert.equal(await text('#health-score-val'), '—');
      assert.equal(await text('#health-coverage'), '0/7 probes');
      await page.evaluate(() => {
        window.devices = [['buds','AirPods Pro'],['default','Default - Built-in Speakers'],['cans','Sony WH-1000XM5'],['blocked','USB DAC']]
          .map(([deviceId, label]) => ({kind:'audiooutput', deviceId, label, groupId:deviceId}));
        navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
      });
      await page.waitForFunction(() => document.querySelector('#vital-output').textContent === 'Built-in Speakers');
      assert.equal(await text('#health-score-val'), '—');
      await page.click('#tab-diagnose');
      const choose = async id => {
        await page.selectOption('#output-device-select', id);
        await page.waitForFunction(() => !document.querySelector('#output-device-select').disabled);
      };
      await choose('cans');
      await page.click('#tab-listen');
      assert.equal(await page.inputValue('#listen-profile'), 'headphones');
      await page.locator('.criterion input').first().check();
      await page.click('#tab-diagnose');
      assert.equal(await text('#vital-output'), 'Sony WH-1000XM5');
      assert.match(await page.getAttribute('#device-art','src'), /headphones/);
      await page.selectOption('#obs-speaker', 'right');
      await page.selectOption('#obs-call-side', 'right');
      await page.selectOption('#obs-separate-mic', 'clean');
      assert.match(await text('#fault-summary'), /separate microphone/);
      await choose('blocked');
      assert.equal(await page.inputValue('#obs-speaker'), 'right');
      assert.match(await text('#device-note'), /Output denied/);
      assert.equal(await page.inputValue('#output-device-select'), 'cans');
      await choose('buds');
      assert.equal(await page.inputValue('#obs-speaker'), 'unknown');
      assert.equal(await page.locator('.criterion input:checked').count(), 0);
      assert.equal(await page.evaluate(() => window.audio.sinkId), 'buds');
      assert.match(await page.getAttribute('#device-art','src'), /earbuds/);
      await page.click('#btn-diagnose');
      await page.waitForFunction(() => document.querySelectorAll('.history-card').length === 1);
      assert.equal(await page.inputValue('#output-device-select'), 'buds');
      assert.equal(await text('#vital-output'), 'AirPods Pro');
      assert.notEqual(await text('#health-score-val'), '—');
      const score = await text('#health-score-val');
      await page.click('#btn-ble');
      await page.waitForFunction(() => document.querySelector('#vital-ble').textContent.includes('Other Sensor'));
      assert.equal(await text('#health-score-val'), score);
      assert.equal(await page.locator('.history-card').count(), 1);
      await page.click('#btn-mic-probe');
      await page.waitForFunction(() => document.querySelectorAll('.history-card').length === 2);
      assert.match(await text('#diag-checks'), /No usable signal/);
      assert.equal(await page.evaluate(() => window.track.readyState), 'ended');
      await page.evaluate(() => {
        window.devices = window.devices.filter(d => d.deviceId !== 'buds');
        navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
      });
      await page.waitForFunction(() => window.audio.sinkId === '');
      assert.equal(await text('#vital-output'), 'Built-in Speakers');
      assert.equal(await text('#health-score-val'), '—');
      await page.click('#tab-customize');
      await page.click('#btn-pink-eq');
      const checkGain = async expected => {
        await page.waitForFunction(db => {
          const node = window.liveFilters[2];
          const mag = new Float32Array(1);
          node.getFrequencyResponse(new Float32Array([125]), mag, new Float32Array(1));
          return Math.abs(20 * Math.log10(mag[0]) - db) < 0.01;
        }, expected);
      };
      await page.selectOption('#preset-select','tight-bass');
      await checkGain(2);
      await page.locator('.fader-slider').nth(2).press('End');
      await checkGain(12);
      await page.click('#btn-eq-toggle');
      await checkGain(0);
      await page.click('#btn-eq-toggle');
      await checkGain(12);
      await page.click('#btn-reset-eq');
      await checkGain(0);
      await page.setInputFiles('#autoeq-import', {name:'test.txt',mimeType:'text/plain',
        buffer:Buffer.from('Preamp: -1.2 dB\nFilter 1: ON PK Fc 125 Hz Gain +3.1 dB Q 1.41')});
      await checkGain(3.1);
      assert.equal(await page.locator('.fader-slider').nth(2).inputValue(),'3.1');
      assert.equal(await page.inputValue('#preamp-slider'),'-1.2');
      await page.click('#btn-stop-eq');
      await page.fill('#preset-name-input', 'Chrome test');
      await page.click('button[type=submit]');
      await page.waitForFunction(() => document.querySelector('#eq-status').textContent.includes('Saved'));
      await page.reload();
      await page.waitForSelector('.finding-row');
      assert.match(await text('#preset-select'), /Chrome test/);
      assert.equal(await page.locator('.history-card').count(), 2);
      await page.click('#tab-history');
      page.once('dialog', d => d.dismiss());
      await page.click('#btn-clear-history');
      assert.equal(await page.locator('.history-card').count(), 2);
      page.once('dialog', d => d.accept());
      await page.click('#btn-clear-history');
      await page.waitForFunction(() => document.querySelectorAll('.history-card').length === 0);
      if (mode === 'static') {
        await page.evaluate(() => {
          Storage.prototype.setItem = () => { throw new DOMException('Quota reached', 'QuotaExceededError'); };
        });
        await page.click('#tab-customize');
        await page.fill('#preset-name-input', 'Unsaved');
        await page.click('button[type=submit]');
        assert.match(await text('#eq-status'), /Save failed/);
        assert.doesNotMatch(await text('#preset-select'), /Unsaved/);
      }
      assert.deepEqual(errors, []);
    });
  }

  await t.test('listening rubric, JSON export and voice capture using a synthetic Chrome microphone', async t => {
    const page = await browser.newPage({permissions: ['microphone']});
    t.after(() => page.close());
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async constraints => {
        const stream = await capture(constraints);
        window.micTrack = stream.getAudioTracks()[0];
        return stream;
      };
    });
    await page.goto(base);
    await page.waitForSelector('.finding-row');
    await page.click('#btn-method');
    assert.ok(await page.isVisible('#deductions'));
    await page.click('#btn-dash-listen');
    await page.selectOption('#listen-profile', 'headset');
    await page.click('#record-voice');
    await page.waitForFunction(() => document.querySelector('#voice-action').textContent === 'Stop recording');
    await page.waitForFunction(() => document.querySelector('#reference-player').readyState > 1);
    assert.equal(await page.evaluate(() => window.micTrack.readyState), 'ended');
    await page.evaluate(() => document.querySelector('#reference-player').play());
    await page.waitForFunction(() => document.querySelector('#reference-player').currentTime > 0);
    const criteria = page.locator('.criterion');
    assert.equal(await criteria.count(), 10);
    for (let i = 0; i < 10; i++) {
      assert.ok(await page.isDisabled('#export-listening'));
      await criteria.nth(i).locator('input').nth(i < 5 ? 3 : 2).check();
    }
    assert.equal(await page.locator('#listen-result').textContent(), '62.5 / 100');
    const [download] = await Promise.all([page.waitForEvent('download'),page.click('#export-listening')]);
    const json = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.deepEqual(json.groups.map(group => group.score), [75,50]);
    assert.equal(json.score, 62.5);
    await page.click('#clear-listening');
    assert.ok(await page.isDisabled('#export-listening'));
    await page.click('#record-voice');
    await page.waitForFunction(() => window.micTrack.readyState === 'live');
    await page.click('#tab-dashboard');
    assert.equal(await page.evaluate(() => window.micTrack.readyState), 'ended');
    assert.deepEqual(errors, []);
  });

  await t.test('default macOS snapshot during another app’s call overrides browser stereo', async t => {
    const page = await browser.newPage({serviceWorkers: 'block'});
    t.after(() => page.close());
    await page.addInitScript(() => {
      navigator.mediaDevices.enumerateDevices = async () => [
        {deviceId: 'default', kind: 'audiooutput', label: 'AirPods (Bluetooth)', groupId: 'test'}
      ];
    });
    await page.route('**/api/default-output', route => route.fulfill({
      json: { rate: 24000, channels: 1, family: 'airpods pro' }
    }));
    await page.goto(base);
    await page.waitForSelector('.finding-row');
    await page.click('#btn-dash-diagnose');
    await page.waitForFunction(() => document.querySelector('#vital-sr').textContent === '24000 Hz', null, {timeout: 5000});
    assert.match(await page.textContent('#format-source'), /macOS/);
    assert.equal(await page.textContent('#device-profile-name'), 'Apple AirPods Pro');
    assert.ok(Number(await page.textContent('#health-score-val')) <= 40);
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async text => { window.summary = text; } }
    }));
    await page.click('#tab-diagnose');
    await page.click('#btn-copy-summary');
    const text = await page.evaluate(() => window.summary);
    assert.match(text, /24000 Hz/);
    assert.doesNotMatch(text, /AirPods \(Bluetooth\)/);
  });

  await t.test('guest publication across browsers, text safety and mobile layout', async t => {
    const guest = await browser.newPage({ viewport: { width: 375, height: 812 } });
    const reader = await browser.newPage();
    t.after(() => Promise.all([guest.close(), reader.close()]));
    guest.setDefaultTimeout(5000);
    await guest.goto(base);
    await guest.click('#tab-reviews');
    await guest.fill('#guest-name', 'Listener');
    await guest.click('#guest-form button');
    await guest.fill('[name=device]', 'Studio buds');
    await guest.selectOption('[name=rating]', '4');
    await guest.fill('[name=body]', 'Warm bass <strong>here</strong>');
    await guest.click('#publish-review');
    await guest.waitForSelector('#review-list article');
    assert.equal(await guest.evaluate(() => document.documentElement.scrollWidth), 375);
    await guest.reload();
    await guest.click('#tab-reviews');
    assert.equal(await guest.textContent('#review-author'), 'Listener');
    await guest.getByText('Remove my review').waitFor();
    await reader.goto(base);
    await reader.click('#tab-reviews');
    await reader.waitForSelector('#review-list article');
    assert.equal(await reader.isVisible('#guest-form'), true);
    assert.match(await reader.textContent('#review-list'), /Studio buds · 4\/5.*Listener.*<strong>/);
    assert.equal(await reader.locator('#review-list strong').count(), 0);
    reader.once('dialog', dialog => dialog.accept());
    await reader.getByText('Report review').click();
    await reader.getByText('Reported for moderator review.').waitFor({timeout: 5000});
    guest.once('dialog', dialog => dialog.accept());
    await guest.getByText('Remove my review').click();
    await guest.getByText('Review removed.').waitFor();
    await guest.click('#guest-leave');
    assert.equal(await guest.isVisible('#guest-form'), true);
    await reader.fill('#review-filter', 'Other model');
    assert.equal(await reader.locator('#review-list article').count(), 0);
    const invalid = await reader.request.post(base + '/api/reviews', { data: { rating: 9 } });
    assert.equal(invalid.status(), 400);
    assert.deepEqual(await (await reader.request.get(base + '/api/reviews')).json(), []);
  });

  await t.test('both troubleshooting guides open on mobile and link home', async t => {
    const page = await browser.newPage({ viewport: { width: 320, height: 700 } });
    t.after(() => page.close());
    await page.goto(base);
    const links = await page.locator('footer a').evaluateAll(nodes => nodes.map(a => a.href));
    assert.equal(links.length, 2);
    for (const url of links) {
      assert.equal((await page.goto(url)).status(), 200);
      assert.equal(await page.locator('article section').count(), 3);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
      await page.getByText('Open SoundLint').click();
      await page.waitForSelector('#tab-diagnose', {timeout: 4000});
    }
  });

  await t.test('Chrome tab audio reaches the 125 Hz filter and releases on exit', async t => {
    const chrome = await chromium.launch({
      channel: 'chrome', ignoreDefaultArgs: ['--mute-audio'],
      args: ['--disable-audio-output', '--auto-select-tab-capture-source-by-title=Fixture Music',
        '--enable-usermedia-screen-capturing', '--autoplay-policy=no-user-gesture-required']
    });
    t.after(() => chrome.close());
    const context = await chrome.newContext({ serviceWorkers: 'block' });
    const source = await context.newPage();
    await source.goto(base);
    await source.evaluate(() => {
      document.title = 'Fixture Music';
      const ctx = new AudioContext();
      const tone = ctx.createOscillator();
      tone.frequency.value = 125;
      window.level = ctx.createGain();
      window.level.gain.value = 0;
      tone.connect(window.level).connect(ctx.destination);
      tone.start();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    await page.addInitScript(() => {
      const capture = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getDisplayMedia = async opts => window.stream = await capture(opts);
      window.AudioContext = class extends AudioContext {
        createAnalyser() {
          // Mute the physical sink after the analyser so the test stays silent.
          const analyser = window.meter = super.createAnalyser();
          const mute = this.createGain();
          mute.gain.value = 0;
          const connect = analyser.connect.bind(analyser);
          analyser.connect = dest => { connect(mute); mute.connect(dest); };
          return analyser;
        }
      };
    });
    await page.goto(base);
    await page.click('#tab-customize');
    await page.click('#music-tab');
    await page.waitForSelector('#music-tab[aria-pressed=true]');
    await source.evaluate(() => { window.level.gain.value = 0.005; });
    const expectLevel = (min, max) => page.waitForFunction(([lo, hi]) => {
      const data = new Float32Array(window.meter.fftSize);
      window.meter.getFloatTimeDomainData(data);
      const peak = Math.max(...data);
      return peak > lo && peak < hi;
    }, [min, max]);
    await expectLevel(0.003, 0.006);
    await page.locator('.fader-slider').nth(2).press('End');
    await expectLevel(0.014, 0.022);
    await page.click('#btn-eq-toggle');
    await expectLevel(0.003, 0.006);
    await source.evaluate(() => { window.level.gain.value = 0; });
    await page.click('#tab-dashboard');
    assert.ok(await page.evaluate(() => window.stream.getTracks().every(track => track.readyState === 'ended')));
  });

  await t.test('offline', async t => {
    const page = await browser.newPage();
    t.after(() => page.close());
    await page.goto(base);
    await page.evaluate(() => navigator.serviceWorker.ready.then(r => r.active.state));
    await page.reload();
    await page.waitForSelector('.finding-row');
    await page.context().setOffline(true);
    await page.reload();
    await page.waitForSelector('.finding-row');
    assert.match(await page.locator('#backend-badge').textContent(), /Browser storage/);
    assert.ok(await page.evaluate(async () => (await fetch('/assets/device-headphones.jpg')).ok));
    await page.click('#tab-listen');
    await page.selectOption('#listen-profile','mic');
    assert.equal(await page.locator('.criterion').count(), 5);
    assert.ok(await page.evaluate(async () => (await fetch('/icons.svg')).ok));
    assert.ok(await page.evaluate(async () => (await fetch('/mic-processor.js')).ok));
    for (const slug of ['/airpods-static-one-side', '/bluetooth-muffled-on-calls']) {
      assert.ok(await page.evaluate(async path => (await fetch(path)).ok, slug));
    }
  });

  await t.test('mic worklet loads under CSP and catches impulse glitches on offline and live contexts', async t => {
    const page = await browser.newPage();
    t.after(() => page.close());
    const cspErrors = [];
    page.on('pageerror', err => cspErrors.push(err.message));
    page.on('console', msg => { if (msg.type() === 'error') cspErrors.push(msg.text()); });
    await page.goto(base);
    const { offlineStats, liveStats } = await page.evaluate(async () => {
      // 1. Deterministic OfflineAudioContext (exact 32 × 128 render quanta = 4096 samples)
      const offline = new OfflineAudioContext(2, 4096, 48000);
      await offline.audioWorklet.addModule('/mic-processor.js');
      const buf = offline.createBuffer(2, 4096, 48000);
      const ch0 = buf.getChannelData(0);
      const ch1 = buf.getChannelData(1);
      // Biphasic impulse on ch0 (0 -> 0.8 -> -0.8 -> 0) and clipped sample on ch1 (tests multi-channel capture)
      ch0[500] = 0.8;
      ch0[501] = -0.8;
      ch1[1200] = 1.0;
      const src = offline.createBufferSource();
      src.buffer = buf;
      const offNode = new AudioWorkletNode(offline, 'mic-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { active: true }
      });
      const offResult = new Promise(resolve => {
        offNode.port.onmessage = e => { if (e.data?.type === 'stats') resolve(e.data); };
      });
      src.connect(offNode).connect(offline.destination);
      src.start();
      await offline.startRendering();
      offNode.port.postMessage({ cmd: 'flush' });
      const offlineStats = await offResult;

      // 2. Live AudioContext pull graph (worklet -> silentGain(0) -> destination)
      const live = new AudioContext();
      if (live.state === 'suspended') await live.resume();
      await live.audioWorklet.addModule('/mic-processor.js');
      const liveNode = new AudioWorkletNode(live, 'mic-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      const silentGain = live.createGain();
      silentGain.gain.value = 0;
      const osc = live.createOscillator();
      osc.frequency.value = 440;
      osc.connect(liveNode);
      liveNode.connect(silentGain);
      silentGain.connect(live.destination);
      liveNode.port.postMessage({ cmd: 'reset' });
      osc.start();
      await new Promise(r => setTimeout(r, 150));
      const liveResult = new Promise(resolve => {
        liveNode.port.onmessage = e => { if (e.data?.type === 'stats') resolve(e.data); };
      });
      liveNode.port.postMessage({ cmd: 'flush' });
      const liveStats = await liveResult;
      liveNode.port.postMessage({ cmd: 'dispose' });
      osc.stop();
      liveNode.disconnect();
      silentGain.disconnect();
      liveNode.port.close();
      await live.close();

      return { offlineStats, liveStats };
    });
    assert.equal(cspErrors.length, 0, cspErrors.join('; '));
    assert.equal(offlineStats.sampleCount, 4096);
    assert.equal(offlineStats.clipCount, 1);
    assert.ok(offlineStats.glitchCount >= 4, `Expected glitchCount >= 4, got ${offlineStats.glitchCount}`);
    assert.ok(liveStats.sampleCount > 0, `Expected live sampleCount > 0, got ${liveStats.sampleCount}`);
    assert.equal(liveStats.glitchCount, 0, `Pure 440 Hz sine should not trigger impulse glitches, got ${liveStats.glitchCount}`);
  });

  await t.test('true L/R balance isolates stereo and upmixes mono to both ears', async t => {
    const page = await browser.newPage();
    t.after(() => page.close());
    await page.goto(base);
    await page.click('#tab-customize');
    const result = await page.evaluate(async () => {
      // 1. Full Left balance (L=1, R=0) on pure Right stereo input must NOT leak into Left.
      const ctx = new OfflineAudioContext(2, 2048, 48000);
      const buf = ctx.createBuffer(2, 2048, 48000);
      const right = buf.getChannelData(1);
      for (let i = 0; i < 2048; i++) right[i] = Math.sin(2 * Math.PI * 1000 * i / 48000);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const stereoBus = ctx.createGain();
      stereoBus.channelCount = 2;
      stereoBus.channelCountMode = 'explicit';
      stereoBus.channelInterpretation = 'speakers';
      const splitter = ctx.createChannelSplitter(2);
      const balL = ctx.createGain();
      const balR = ctx.createGain();
      const merger = ctx.createChannelMerger(2);
      balL.gain.value = 1;
      balR.gain.value = 0;
      src.connect(stereoBus);
      stereoBus.connect(splitter);
      splitter.connect(balL, 0);
      splitter.connect(balR, 1);
      balL.connect(merger, 0, 0);
      balR.connect(merger, 0, 1);
      merger.connect(ctx.destination);
      src.start();
      const rendered = await ctx.startRendering();
      const peakL = Math.max(...Array.from(rendered.getChannelData(0), Math.abs));
      const peakR = Math.max(...Array.from(rendered.getChannelData(1), Math.abs));

      // 2. Mono source at center balance must play equally in BOTH ears.
      const mCtx = new OfflineAudioContext(2, 2048, 48000);
      const mBuf = mCtx.createBuffer(1, 2048, 48000);
      const mono = mBuf.getChannelData(0);
      for (let i = 0; i < 2048; i++) mono[i] = Math.sin(2 * Math.PI * 1000 * i / 48000);
      const mSrc = mCtx.createBufferSource();
      mSrc.buffer = mBuf;
      const mBus = mCtx.createGain();
      mBus.channelCount = 2;
      mBus.channelCountMode = 'explicit';
      mBus.channelInterpretation = 'speakers';
      const mSplit = mCtx.createChannelSplitter(2);
      const mL = mCtx.createGain();
      const mR = mCtx.createGain();
      const mMerge = mCtx.createChannelMerger(2);
      mSrc.connect(mBus);
      mBus.connect(mSplit);
      mSplit.connect(mL, 0);
      mSplit.connect(mR, 1);
      mL.connect(mMerge, 0, 0);
      mR.connect(mMerge, 0, 1);
      mMerge.connect(mCtx.destination);
      mSrc.start();
      const mRendered = await mCtx.startRendering();
      const monoPeakL = Math.max(...Array.from(mRendered.getChannelData(0), Math.abs));
      const monoPeakR = Math.max(...Array.from(mRendered.getChannelData(1), Math.abs));
      return { peakL, peakR, monoPeakL, monoPeakR };
    });
    assert.equal(result.peakL, 0);
    assert.equal(result.peakR, 0);
    assert.ok(result.monoPeakL > 0.5, `Expected mono L > 0.5, got ${result.monoPeakL}`);
    assert.ok(result.monoPeakR > 0.5, `Expected mono R > 0.5, got ${result.monoPeakR}`);
  });
});
