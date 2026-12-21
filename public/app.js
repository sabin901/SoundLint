// SoundLint — strict TypeScript application orchestrator.
// Dual-mode: uses /api/* locally when available, or private browser localStorage + shared engine.mjs when deployed statically.
import { applyEqToGraph, connectMusicTab, drawViewport, ensureAudioGraph, nudgeBalance, runBalanceRefTone, runChannelTone, runPhaseTest, runPinkNoise, runSweepTest, stopAcousticTest, stopSpectrumLoop, syncSpectrumLoopState } from './audio.js';
import { BUILTIN_PRESETS, EQ_BANDS, RULE_VERSION, classifyFault, diagnoseSession, diffDiagnosticReports, formatTextSummary, matchDeviceProfile, parseAutoEqTxt, validatePresetInput } from './engine.mjs';
import { setupListening } from './listening.js';
import { measureClockJitter, measureMicArtifacts } from './probes.js';
import { buildExportReport, getObservations, renderConnectCapabilities, renderDashboard, renderDiagnosis, renderEqSliders, renderFaultVerdict, renderHistory, renderPresetSelect } from './render.js';
import { setupReviews } from './reviews.js';
import { LS_HISTORY_KEY, LS_PRESETS_KEY, MAX_CUSTOM_PRESETS, MAX_LOCAL_HISTORY, byId, formatBalance, formatDb, readJsonSafe, readLocalArray, setPill, state, writeLocalArray } from './state.js';
function switchView(view) {
    if (state.activeView === 'listen' && view !== 'listen')
        listening.leave();
    if (view !== 'customize' && (view !== 'diagnose' || byId('music-tab').getAttribute('aria-pressed') === 'true'))
        stopAcousticTest();
    if (view === 'listen')
        byId('audio-player').pause();
    state.activeView = view;
    window.scrollTo(0, 0);
    const views = ['dashboard', 'diagnose', 'listen', 'customize', 'history', 'reviews'];
    for (const v of views) {
        byId(`view-${v}`).classList.toggle('active', v === view);
        const tab = byId(`tab-${v}`);
        tab.classList.toggle('active', v === view);
        if (v === view)
            tab.setAttribute('aria-current', 'page');
        else
            tab.removeAttribute('aria-current');
    }
    if (view === 'customize') {
        drawViewport();
        syncSpectrumLoopState();
    }
    else {
        stopSpectrumLoop();
    }
}
// --- Device Detection & Diagnostics ---
let runId = 0;
let probing = false;
let refreshPending = false;
async function detectAndDiagnose(action = 'preview') {
    if (probing) {
        if (action === 'preview')
            refreshPending = true;
        return;
    }
    const id = ++runId;
    const select = byId('output-device-select');
    const note = byId('device-note');
    const buttons = ['btn-dash-diagnose', 'btn-diagnose', 'btn-mic-probe', 'btn-connect-mic'].map(k => byId(k));
    const measuring = action === 'measure' || action === 'mic';
    let stream;
    let ctx = state.audioCtx;
    let preMicJitterMs = null;
    try {
        if (action !== 'preview') {
            probing = true;
            for (const button of buttons)
                button.disabled = true;
            select.disabled = true;
            note.textContent = action === 'mic' ? 'Measuring playback clock, then sampling microphone…' : 'Checking output…';
            ctx = ensureAudioGraph();
            if (ctx.state !== 'running')
                await ctx.resume();
            if (action === 'switch') {
                if (!ctx.setSinkId)
                    throw new Error('Select the output in system settings.');
                await ctx.setSinkId(select.value);
            }
            if (action === 'mic') {
                stopAcousticTest();
                byId('audio-player').pause();
                // Measure playback clock jitter BEFORE opening the BT mic so A2DP→HFP handoff doesn't cause a false spike
                preMicJitterMs = await measureClockJitter();
                stream = await navigator.mediaDevices.getUserMedia({
                    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
                });
            }
        }
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (id !== runId)
            return;
        const outputs = devices.filter(d => d.kind === 'audiooutput');
        const inputs = devices.filter(d => d.kind === 'audioinput');
        const sink = ctx?.sinkId || '';
        let output = sink ? outputs.find(d => d.deviceId === sink) : undefined;
        if (sink && !output && ctx?.setSinkId) {
            await ctx.setSinkId('');
            if (id !== runId)
                return;
            note.textContent = 'Selected output disconnected. Using the system default.';
        }
        output ??= outputs.find(d => d.deviceId === 'default') ?? outputs[0];
        const track = stream?.getAudioTracks()[0];
        const settings = track?.getSettings();
        const input = inputs.find(d => settings?.deviceId && d.deviceId === settings.deviceId)
            ?? inputs.find(d => d.deviceId === 'default') ?? inputs[0];
        const outputLabel = (output?.label ?? '').replace(/^Default\s*-\s*/i, '');
        const inputLabel = (track?.label || input?.label || '').replace(/^Default\s*-\s*/i, '');
        const choices = outputs.filter(o => o.deviceId && o.deviceId !== 'default' && o.label);
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const routable = typeof (ctx ?? AudioCtx?.prototype)?.setSinkId === 'function';
        byId('sink-switcher-row').hidden = !routable || choices.length === 0;
        select.replaceChildren(new Option('System default', ''), ...choices.map(o => new Option(o.label, o.deviceId)));
        select.value = ctx?.sinkId || '';
        const outputGroupId = output?.groupId ?? '';
        const inputGroupId = settings?.groupId || input?.groupId || '';
        if (action === 'preview' &&
            state.lastReport &&
            outputLabel === state.outputLabel &&
            inputLabel === state.inputLabel &&
            outputGroupId === state.outputGroupId &&
            inputGroupId === state.inputGroupId)
            return;
        if (state.outputLabel && outputLabel && (outputLabel !== state.outputLabel || outputGroupId !== state.outputGroupId)) {
            listening.route(outputLabel, matchDeviceProfile(outputLabel).formFactor);
            for (const field of document.querySelectorAll('.obs-grid select')) {
                field.value = 'unknown';
            }
        }
        else if (!state.outputLabel && outputLabel) {
            listening.route(outputLabel, matchDeviceProfile(outputLabel).formFactor);
        }
        state.outputLabel = outputLabel;
        state.inputLabel = inputLabel;
        state.outputGroupId = outputGroupId;
        state.inputGroupId = inputGroupId;
        const mic = stream ? await measureMicArtifacts(stream) : null;
        const clockJitterMs = action === 'mic' ? preMicJitterMs : measuring ? await measureClockJitter() : null;
        // Sample while the microphone is still active. An explicit sink may differ from the Mac default.
        const macOutput = measuring && state.backendOnline && !ctx?.sinkId && output?.deviceId === 'default' && outputLabel
            ? await fetch('/api/default-output', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(2400)
            }).then(res => res.ok ? res.json() : null).catch(() => null)
            : null;
        const usable = track && !track.muted && track.readyState === 'live';
        stream?.getTracks().forEach(t => t.stop());
        stream = undefined;
        if (id !== runId)
            return;
        const running = measuring && ctx?.state === 'running' ? ctx : null;
        const payload = {
            outputLabel, inputLabel,
            outputGroupId, inputGroupId,
            macOutput, sampleRate: running?.sampleRate,
            outputChannels: running?.destination.channelCount,
            baseLatencyMs: running ? running.baseLatency * 1000 : null,
            outputLatencyMs: running && running.outputLatency > 0 ? running.outputLatency * 1000 : null,
            micActive: Boolean(track),
            inputSampleRate: settings?.sampleRate,
            inputChannels: settings?.channelCount,
            ...(usable ? mic : null), clockJitterMs
        };
        if (action !== 'preview') {
            note.textContent = action === 'switch' ? 'App output switched. Run a diagnosis for a new reading.'
                : action === 'mic' ? 'Microphone released. Results describe the sample taken during the probe.'
                    : 'Playback checks complete. Microphone testing is optional.';
        }
        await runDiagnosis(payload, measuring, id);
    }
    catch (err) {
        if (id !== runId)
            return;
        select.value = ctx?.sinkId || '';
        const message = err instanceof Error ? err.message : String(err);
        note.textContent = action === 'mic' && err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Microphone permission denied. You can still run playback checks. To retry, allow microphone access in site settings.'
            : `Could not complete the check. ${message}`;
        byId('dash-subtitle').textContent = note.textContent;
        if (!state.lastReport)
            await runDiagnosis({}, false, id);
    }
    finally {
        stream?.getTracks().forEach(t => t.stop());
        if (action !== 'preview') {
            probing = false;
            for (const button of buttons)
                button.disabled = false;
            select.disabled = false;
            if (refreshPending) {
                refreshPending = false;
                void detectAndDiagnose();
            }
        }
    }
}
async function scanBleBattery() {
    const nav = navigator;
    if (!nav.bluetooth) {
        byId('vital-ble').textContent = 'Unsupported';
        byId('device-note').textContent = 'Use desktop Chrome/Edge on localhost or HTTPS for Web Bluetooth.';
        return;
    }
    const decoder = new TextDecoder('utf-8');
    const readText = async (service, charName) => {
        try {
            const ch = await service.getCharacteristic(charName);
            return decoder.decode(await ch.readValue()).trim();
        }
        catch {
            return '';
        }
    };
    let device = null;
    const buttons = ['btn-ble', 'btn-connect-ble'].map(id => byId(id));
    for (const button of buttons)
        button.disabled = true;
    byId('vital-ble').textContent = 'Scanning…';
    try {
        device = await nav.bluetooth.requestDevice({
            acceptAllDevices: true,
            optionalServices: ['battery_service', 'device_information']
        });
        const server = await device.gatt.connect();
        const parts = [];
        try {
            const batService = await server.getPrimaryService('battery_service');
            const batChar = await batService.getCharacteristic('battery_level');
            const battery = (await batChar.readValue()).getUint8(0);
            if (battery <= 100)
                parts.push(`${battery}%`);
        }
        catch { /* optional */ }
        try {
            const infoService = await server.getPrimaryService('device_information');
            for (const key of ['manufacturer_name', 'model_number', 'firmware_revision', 'hardware_revision']) {
                const value = await readText(infoService, key + '_string');
                if (value)
                    parts.push(key.replaceAll('_', ' ') + ' ' + value);
            }
        }
        catch { /* optional */ }
        const summary = `${device.name || 'Unnamed BLE device'} · ${parts.join(' · ') || 'No standard battery or device info'}`;
        byId('vital-ble').textContent = summary;
        byId('device-note').textContent = `Separate Bluetooth scan · ${summary}. Excluded from the playback report.`;
    }
    catch (err) {
        const raw = err instanceof Error ? err.message : String(err);
        const cancelled = (err instanceof DOMException && err.name === 'NotFoundError') || /cancelled|canceled/i.test(raw);
        byId('vital-ble').textContent = cancelled ? 'Cancelled' : 'No reading';
        byId('device-note').textContent = cancelled
            ? 'BLE scan cancelled — no accessory selected. (AirPods audio connects in macOS/Windows Bluetooth, not here.)'
            : `Bluetooth scan stopped. ${raw}`;
    }
    finally {
        for (const button of buttons)
            button.disabled = false;
        try {
            device?.gatt.disconnect?.();
        }
        catch { /* ignore */ }
    }
}
async function runDiagnosis(payload, save, id) {
    const preview = diagnoseSession(payload);
    if (!save || preview.score === null) {
        state.lastReport = preview;
        renderDashboard(preview);
        renderDiagnosis(preview);
        renderHistory();
        return;
    }
    let report = null;
    if (state.backendOnline) {
        try {
            const res = await fetch('/api/diagnose', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            if (res.ok)
                report = (await res.json());
        }
        catch {
            // Render the local result below without mixing the two history stores.
        }
        if (!report) {
            byId('device-note').textContent = 'Server unreachable. This result was not saved.';
            report = preview;
        }
    }
    if (!report) {
        const localReport = preview;
        const prevSame = state.history.find((h) => h.deviceKey === localReport.deviceKey &&
            h.ruleVersion === localReport.ruleVersion &&
            h.metrics?.formatSource === localReport.metrics.formatSource) ?? null;
        const changes = diffDiagnosticReports(prevSame, localReport);
        localReport.changesSinceLastRun = changes;
        report = localReport;
        const snapshot = {
            id: `diag-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: report.timestamp,
            ruleVersion: report.ruleVersion,
            deviceKey: report.deviceKey,
            profileId: report.profile.id,
            profileName: report.profile.name,
            outputLabel: report.profile.matchedLabel ?? report.profile.name,
            score: preview.score,
            overall: report.overall,
            issueCount: report.issueCount,
            warnCount: report.warnCount,
            coverage: report.coverage,
            metrics: report.metrics,
            changes
        };
        const next = [snapshot, ...state.history].slice(0, MAX_LOCAL_HISTORY);
        if (writeLocalArray(LS_HISTORY_KEY, next))
            state.history = next;
        else
            byId('device-note').textContent = 'Browser storage unavailable. This result was not saved.';
    }
    if (id !== runId)
        return;
    state.lastReport = report;
    renderDashboard(report);
    renderDiagnosis(report);
    if (state.backendOnline) {
        await loadHistory();
    }
    else {
        renderHistory();
    }
}
async function loadHistory() {
    if (!state.backendOnline) {
        state.history = readLocalArray(LS_HISTORY_KEY).filter(isValidSnapshot);
        renderHistory();
        return;
    }
    const reqId = ++state.historyReqId;
    try {
        const res = await fetch('/api/diagnostics/history');
        if (!res.ok)
            throw new Error('History request failed');
        const data = (await res.json());
        if (reqId === state.historyReqId) {
            byId('history-status').textContent = '';
            state.history = data.history;
            renderHistory();
        }
    }
    catch {
        if (reqId === state.historyReqId) {
            byId('history-status').textContent = 'Could not refresh history from the local server.';
        }
    }
}
function loadPresetById(id) {
    const p = state.presets.find((x) => x.id === id);
    if (!p)
        return;
    state.activePresetId = p.id;
    state.preampDb = p.preampDb;
    state.gainsDb = [...p.gainsDb];
    state.balance = p.balance ?? 0;
    renderEqSliders();
    renderPresetSelect();
    applyEqToGraph();
}
function exportEqualizerApo() {
    const safeDevice = (state.outputLabel || 'Wireless Device').replace(/[\r\n]+/g, ' ').trim();
    const lines = [
        '# Exported from SoundLint',
        `# Device: ${safeDevice}`,
        `Preamp: ${state.preampDb.toFixed(1)} dB`
    ];
    state.eqBands.forEach((freq, idx) => {
        const type = idx === 0 ? 'LSC' : idx === state.eqBands.length - 1 ? 'HSC' : 'PK';
        lines.push(`Filter ${idx + 1}: ON ${type} Fc ${freq} Hz Gain ${(state.gainsDb[idx] ?? 0).toFixed(1)} dB Q 1.00`);
    });
    const blob = new Blob([`${lines.join('\n')}\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'soundlint-eq-preset.txt';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    byId('eq-status').textContent = 'Exported soundlint-eq-preset.txt (Equalizer APO / Peace / AutoEq).';
}
function isValidPreset(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p))
        return false;
    const row = p;
    return (typeof row.id === 'string' &&
        typeof row.name === 'string' &&
        typeof row.preampDb === 'number' &&
        Array.isArray(row.gainsDb) &&
        row.gainsDb.length === EQ_BANDS.length &&
        row.gainsDb.every(v => typeof v === 'number' && Number.isFinite(v)));
}
function isValidSnapshot(h) {
    if (!h || typeof h !== 'object' || Array.isArray(h))
        return false;
    const row = h;
    return (typeof row.id === 'string' &&
        typeof row.timestamp === 'string' &&
        typeof row.deviceKey === 'string' &&
        typeof row.profileName === 'string' &&
        typeof row.score === 'number' &&
        typeof row.overall === 'string' &&
        Boolean(row.coverage && typeof row.coverage.measuredCount === 'number'));
}
async function initBackend() {
    const isLocalHost = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
    if (isLocalHost) {
        try {
            const [healthRes, presetsRes] = await Promise.all([fetch('/api/health'), fetch('/api/presets')]);
            if (!healthRes.ok || !presetsRes.ok)
                throw new Error('Backend unavailable');
            const health = (await healthRes.json());
            const presetsData = (await presetsRes.json());
            state.backendOnline = true;
            state.eqBands = health.eqBands;
            state.presets = presetsData.presets;
            setPill(byId('backend-badge'), 'Online · Local server', 'ok');
            byId('rule-version').textContent = health.ruleVersion;
            renderPresetSelect();
            loadPresetById(state.activePresetId);
            return;
        }
        catch {
            // Fall back to browser storage when no local server is running.
        }
    }
    state.backendOnline = false;
    state.eqBands = [...EQ_BANDS];
    state.presets = [...BUILTIN_PRESETS, ...readLocalArray(LS_PRESETS_KEY).filter(isValidPreset)];
    state.history = readLocalArray(LS_HISTORY_KEY).filter(isValidSnapshot);
    setPill(byId('backend-badge'), 'Browser storage', 'ok');
    byId('rule-version').textContent = RULE_VERSION;
    renderPresetSelect();
    loadPresetById(state.activePresetId);
    if (!isLocalHost && navigator.onLine && !document.querySelector('script[src="/_vercel/insights/script.js"]')) {
        const s = document.createElement('script');
        s.defer = true;
        s.src = '/_vercel/insights/script.js';
        document.head.appendChild(s);
    }
}
function wireEvents() {
    byId('tab-listen').addEventListener('click', () => switchView('listen'));
    byId('btn-dash-listen').addEventListener('click', () => switchView('listen'));
    for (const id of ['btn-method', 'close-method']) {
        byId(id).addEventListener('click', () => {
            const panel = byId('method');
            panel.hidden = !panel.hidden;
            byId('btn-method').setAttribute('aria-expanded', String(!panel.hidden));
            if (panel.hidden)
                byId('btn-method').focus();
            else
                panel.scrollIntoView({ block: 'nearest' });
        });
    }
    byId('tab-dashboard').addEventListener('click', () => switchView('dashboard'));
    byId('tab-diagnose').addEventListener('click', () => switchView('diagnose'));
    const loadReviews = setupReviews();
    byId('tab-reviews').addEventListener('click', () => {
        switchView('reviews');
        void loadReviews();
    });
    byId('tab-customize').addEventListener('click', () => switchView('customize'));
    byId('tab-history').addEventListener('click', () => switchView('history'));
    byId('btn-dash-diagnose').addEventListener('click', () => void detectAndDiagnose('measure'));
    byId('btn-dash-connect').addEventListener('click', () => {
        const panel = byId('connect-panel');
        panel.hidden = !panel.hidden;
        byId('btn-dash-connect').setAttribute('aria-expanded', String(!panel.hidden));
        if (!panel.hidden) {
            renderConnectCapabilities();
            panel.scrollIntoView({ block: 'nearest' });
        }
    });
    byId('btn-connect-close').addEventListener('click', () => {
        byId('connect-panel').hidden = true;
        byId('btn-dash-connect').setAttribute('aria-expanded', 'false');
        byId('btn-dash-connect').focus();
    });
    byId('btn-connect-mic').addEventListener('click', () => {
        switchView('diagnose');
        void detectAndDiagnose('mic');
    });
    byId('btn-connect-ble').addEventListener('click', () => void scanBleBattery());
    byId('btn-connect-route').addEventListener('click', () => switchView('diagnose'));
    byId('btn-dash-customize').addEventListener('click', () => switchView('customize'));
    byId('btn-dash-checks').addEventListener('click', () => switchView('diagnose'));
    byId('btn-diagnose').addEventListener('click', () => void detectAndDiagnose('measure'));
    byId('btn-mic-probe').addEventListener('click', () => void detectAndDiagnose('mic'));
    byId('btn-ble').addEventListener('click', () => void scanBleBattery());
    byId('btn-print-receipt').addEventListener('click', () => {
        switchView('diagnose');
        window.print();
    });
    byId('btn-download-receipt').addEventListener('click', () => {
        const exported = buildExportReport();
        if (!exported) {
            byId('device-note').textContent = 'Run checks first to export a diagnostic report.';
            return;
        }
        const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `soundlint-report-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        byId('device-note').textContent = 'Downloaded diagnostic report JSON.';
    });
    for (const field of document.querySelectorAll('.obs-grid select')) {
        field.addEventListener('change', renderFaultVerdict);
    }
    byId('output-device-select').addEventListener('change', () => void detectAndDiagnose('switch'));
    byId('autoeq-import').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file)
            return;
        e.target.value = '';
        if (file.size > 65536) {
            byId('eq-status').textContent = 'Import failed. Choose a text file up to 64 KB.';
            return;
        }
        const text = await file.text();
        const parsed = parseAutoEqTxt(text);
        if (!parsed.ok || !parsed.value) {
            byId('eq-status').textContent = `Import failed: ${parsed.error ?? 'Invalid AutoEq file.'}`;
            return;
        }
        state.preampDb = parsed.value.preampDb;
        state.gainsDb = [...parsed.value.gainsDb];
        renderEqSliders();
        applyEqToGraph();
        byId('eq-status').textContent = `Imported ${parsed.value.filtersMapped} filter(s) from ${file.name}. Approximation on 10 fixed bands. Filter widths and shapes may differ.`;
    });
    byId('btn-copy-summary').addEventListener('click', async () => {
        const verdict = classifyFault(state.lastReport, getObservations());
        const text = formatTextSummary(state.lastReport, verdict);
        try {
            await navigator.clipboard.writeText(text);
            byId('device-note').textContent = 'Copied summary without personal device names.';
        }
        catch {
            byId('device-note').textContent = 'Clipboard permission denied.';
        }
    });
    byId('btn-copy-receipt').addEventListener('click', async () => {
        const exported = buildExportReport();
        if (!exported) {
            byId('device-note').textContent = 'Run checks first to copy a diagnostic report.';
            return;
        }
        try {
            await navigator.clipboard.writeText(JSON.stringify(exported, null, 2));
            byId('device-note').textContent = 'Copied diagnostic report JSON to clipboard.';
        }
        catch {
            byId('device-note').textContent = 'Clipboard permission denied.';
        }
    });
    byId('btn-test-left').addEventListener('click', () => runChannelTone('left'));
    byId('btn-test-right').addEventListener('click', () => runChannelTone('right'));
    byId('btn-test-phase').addEventListener('click', () => runPhaseTest());
    byId('btn-test-sweep').addEventListener('click', () => runSweepTest());
    byId('btn-test-pink').addEventListener('click', () => runPinkNoise());
    byId('btn-test-stop').addEventListener('click', () => stopAcousticTest());
    byId('btn-pink-eq').addEventListener('click', () => runPinkNoise());
    byId('btn-stop-eq').addEventListener('click', () => {
        stopAcousticTest();
        byId('audio-player').pause();
    });
    byId('btn-eq-toggle').addEventListener('click', () => {
        ensureAudioGraph();
        state.eqEnabled = !state.eqEnabled;
        applyEqToGraph();
    });
    byId('btn-reset-eq').addEventListener('click', () => loadPresetById('flat'));
    byId('btn-export-apo').addEventListener('click', () => exportEqualizerApo());
    byId('btn-bal-play').addEventListener('click', () => runBalanceRefTone());
    byId('btn-bal-left').addEventListener('click', () => nudgeBalance(-0.05));
    byId('btn-bal-center').addEventListener('click', () => nudgeBalance(0));
    byId('btn-bal-right').addEventListener('click', () => nudgeBalance(0.05));
    byId('preset-select').addEventListener('change', (e) => {
        loadPresetById(e.target.value);
    });
    byId('preamp-slider').addEventListener('input', (e) => {
        state.preampDb = Number(e.target.value);
        byId('preamp-val').textContent = formatDb(state.preampDb);
        applyEqToGraph();
    });
    byId('balance-slider').addEventListener('input', (e) => {
        state.balance = Number(e.target.value);
        byId('balance-val').textContent = formatBalance(state.balance);
        applyEqToGraph();
    });
    const player = byId('audio-player');
    const musicTab = byId('music-tab');
    musicTab.hidden = !navigator.mediaDevices?.getDisplayMedia || !('suppressLocalAudioPlayback' in navigator.mediaDevices.getSupportedConstraints());
    musicTab.addEventListener('click', () => void connectMusicTab());
    player.addEventListener('play', () => { stopAcousticTest(); ensureAudioGraph(); syncSpectrumLoopState(); });
    player.addEventListener('pause', () => syncSpectrumLoopState());
    player.addEventListener('ended', () => syncSpectrumLoopState());
    player.addEventListener('error', () => {
        byId('eq-status').textContent = 'Cannot play this audio file. Choose another format.';
        syncSpectrumLoopState();
    });
    byId('audio-file').addEventListener('change', (e) => {
        const inputEl = e.target;
        const file = inputEl.files?.[0];
        if (!file)
            return;
        inputEl.value = '';
        ensureAudioGraph();
        if (state.fileObjectUrl)
            URL.revokeObjectURL(state.fileObjectUrl);
        state.fileObjectUrl = URL.createObjectURL(file);
        player.src = state.fileObjectUrl;
        void player.play().catch(() => {
            byId('eq-status').textContent = 'Playback failed. Check the audio format and try Play again.';
        });
    });
    byId('save-preset-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = byId('preset-name-input');
        const name = input.value.trim();
        if (!name) {
            byId('eq-status').textContent = 'Enter a preset name before saving.';
            return;
        }
        const rawPreset = {
            name,
            targetDevice: state.lastReport?.profile?.id || 'all',
            preampDb: state.preampDb,
            gainsDb: state.gainsDb,
            balance: state.balance
        };
        if (!state.backendOnline) {
            const check = validatePresetInput(rawPreset);
            if (!check.ok || !check.value) {
                byId('eq-status').textContent = `Save failed: ${check.error ?? 'Invalid preset'}`;
                return;
            }
            const existingCustom = readLocalArray(LS_PRESETS_KEY);
            if (existingCustom.length >= MAX_CUSTOM_PRESETS) {
                byId('eq-status').textContent = `Save failed: Maximum of ${MAX_CUSTOM_PRESETS} custom presets reached.`;
                return;
            }
            const uniquePart = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID().slice(0, 8)
                : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
            const preset = {
                id: `custom-${uniquePart}`,
                builtin: false,
                ...check.value
            };
            if (!writeLocalArray(LS_PRESETS_KEY, [...existingCustom, preset])) {
                byId('eq-status').textContent = 'Save failed. Browser storage is full or unavailable.';
                return;
            }
            state.presets.push(preset);
            state.activePresetId = preset.id;
            input.value = '';
            renderPresetSelect();
            byId('eq-status').textContent = `Saved "${preset.name}" privately in your browser.`;
            return;
        }
        try {
            const res = await fetch('/api/presets', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(rawPreset)
            });
            const data = await readJsonSafe(res);
            if (!res.ok || !data.preset) {
                byId('eq-status').textContent = `Save failed: ${String(data.error ?? `HTTP ${res.status}`)}`;
                return;
            }
            const preset = data.preset;
            state.presets.push(preset);
            state.activePresetId = preset.id;
            input.value = '';
            renderPresetSelect();
            byId('eq-status').textContent = `Saved preset "${preset.name}".`;
        }
        catch {
            byId('eq-status').textContent = 'Could not reach backend.';
        }
    });
    byId('btn-delete-preset').addEventListener('click', async () => {
        const id = state.activePresetId;
        if (!id.startsWith('custom-'))
            return;
        if (!window.confirm('Delete this custom EQ preset?'))
            return;
        if (!state.backendOnline) {
            const nextCustom = readLocalArray(LS_PRESETS_KEY).filter((p) => p.id !== id);
            if (!writeLocalArray(LS_PRESETS_KEY, nextCustom)) {
                byId('eq-status').textContent = 'Delete failed. Browser storage is unavailable.';
                return;
            }
            state.presets = state.presets.filter((p) => p.id !== id);
            state.activePresetId = 'balanced-reference';
            renderPresetSelect();
            loadPresetById(state.activePresetId);
            byId('eq-status').textContent = 'Custom preset deleted from browser storage.';
            return;
        }
        try {
            const res = await fetch(`/api/presets/${encodeURIComponent(id)}`, { method: 'DELETE' });
            if (!res.ok) {
                const data = await readJsonSafe(res);
                byId('eq-status').textContent = `Delete failed: ${String(data.error ?? `HTTP ${res.status}`)}`;
                return;
            }
            state.presets = state.presets.filter((p) => p.id !== id);
            state.activePresetId = 'balanced-reference';
            renderPresetSelect();
            loadPresetById(state.activePresetId);
            byId('eq-status').textContent = 'Custom preset deleted.';
        }
        catch {
            byId('eq-status').textContent = 'Could not reach backend.';
        }
    });
    byId('history-filter').addEventListener('change', () => renderHistory());
    byId('btn-clear-history').addEventListener('click', async () => {
        if (state.history.length === 0)
            return;
        if (!window.confirm('Clear all saved diagnostic snapshots?'))
            return;
        if (!state.backendOnline) {
            if (!writeLocalArray(LS_HISTORY_KEY, [])) {
                byId('history-status').textContent = 'Could not clear browser history.';
                return;
            }
            byId('history-status').textContent = 'Diagnostic history cleared.';
            state.history = [];
            renderHistory();
            return;
        }
        try {
            const res = await fetch('/api/diagnostics/history', { method: 'DELETE' });
            if (!res.ok) {
                const data = await readJsonSafe(res);
                byId('history-status').textContent = `Clear history failed: ${String(data.error ?? `HTTP ${res.status}`)}`;
                return;
            }
            state.historyReqId++;
            state.history = [];
            renderHistory();
            byId('history-status').textContent = 'Diagnostic history cleared.';
        }
        catch {
            byId('history-status').textContent = 'Could not reach server to clear history.';
        }
    });
    window.addEventListener('resize', () => {
        if (state.activeView === 'customize')
            drawViewport();
    });
    window.addEventListener('pagehide', (event) => {
        stopAcousticTest();
        stopSpectrumLoop();
        if (event.persisted)
            return;
        if (state.fileObjectUrl)
            URL.revokeObjectURL(state.fileObjectUrl);
        if (state.audioCtx)
            void state.audioCtx.close();
    });
    navigator.mediaDevices?.addEventListener?.('devicechange', () => {
        void detectAndDiagnose();
    });
}
const listening = setupListening(ensureAudioGraph, () => {
    stopAcousticTest();
    byId('audio-player').pause();
});
wireEvents();
renderEqSliders();
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => { });
}
void initBackend().then(loadHistory).then(() => detectAndDiagnose());
