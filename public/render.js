// SoundLint DOM rendering helpers for overview, diagnostics, history sparkline, EQ, and capabilities.
import { applyEqToGraph } from './audio.js';
import { RULE_VERSION, classifyFault } from './engine.mjs';
import { STATUS_LABELS, byId, formatBalance, formatDb, formatFreq, setPill, state } from './state.js';
// --- Rendering ---
export function renderDashboard(report) {
    const art = byId('device-art');
    const shape = report.profile.formFactor;
    const artwork = shape === 'over-ear' ? 'headphones' : shape;
    art.hidden = !['earbuds', 'headphones', 'speaker'].includes(artwork ?? '');
    if (!art.hidden)
        art.src = `/assets/device-${artwork}.jpg`;
    const speaker = shape === 'speaker';
    byId('ear-guide').hidden = speaker;
    for (const key of ['obs-mode-off', 'obs-mode-anc', 'obs-mic-side', 'obs-call-side', 'obs-separate-mic']) {
        byId(key).closest('label').hidden = speaker;
    }
    byId('dash-device-name').textContent = state.outputLabel || 'System audio';
    byId('dash-subtitle').textContent = !state.outputLabel
        ? 'Open Device setup to identify your speakers or headphones.'
        : report.score === null ? 'Run checks to measure the current playback route.'
            : 'Playback checks complete. Use the listening test to rate what you hear.';
    byId('conn-dot').classList.toggle('connected', Boolean(state.outputLabel));
    const deductions = byId('deductions');
    deductions.replaceChildren();
    if (report.score === null) {
        const li = document.createElement('li');
        li.textContent = 'Waiting for a named output and playback measurements.';
        deductions.append(li);
    }
    else {
        for (const item of report.scoreBreakdown) {
            const li = document.createElement('li');
            li.textContent = item.delta + ' · ' + item.reason;
            deductions.append(li);
        }
        const rawTotal = 100 + report.scoreBreakdown.reduce((sum, item) => sum + item.delta, 0);
        const total = document.createElement('li');
        const suffix = rawTotal < 0 ? ` (clamped at 0 from ${rawTotal})` : '';
        total.textContent = '100' + report.scoreBreakdown.map(item => ' − ' + Math.abs(item.delta)).join('') + ' = ' + report.score + ' points' + suffix;
        deductions.append(total);
    }
    // Health ring (circumference 2 * pi * 50 ≈ 314.16)
    const circumference = 314.16;
    const arc = byId('health-ring-arc');
    const clamped = Math.max(0, Math.min(100, report.score ?? 0));
    arc.style.strokeDashoffset = String(circumference * (1 - clamped / 100));
    arc.setAttribute('class', `ring-arc is-${report.overall}`);
    byId('health-score-val').textContent = report.score === null ? '—' : String(clamped);
    byId('health-score-label').textContent = report.score === null ? 'Pending'
        : report.overall !== 'ok' ? STATUS_LABELS[report.overall]
            : report.coverage.measuredCount < report.coverage.totalMeasurable ? 'Partial' : 'Measured';
    byId('health-coverage').textContent = `${report.coverage.measuredCount}/${report.coverage.totalMeasurable} probes`;
    setPill(byId('dash-overall'), report.score === null ? 'Incomplete' : STATUS_LABELS[report.overall], report.score === null ? 'info' : report.overall);
    // Vitals
    byId('format-source').textContent = report.score === null ? 'Format pending'
        : report.metrics.formatSource === 'macOS default' ? 'macOS default output · snapshot'
            : 'Browser only · actual output unverified';
    byId('vital-output').textContent = state.outputLabel || 'Name unavailable';
    byId('vital-channels').textContent = report.metrics.outputChannels ? `${report.metrics.outputChannels} ch configured` : 'Channels: —';
    byId('vital-mic').textContent = state.inputLabel || 'Name unavailable';
    const hfpCheck = report.checks.find((c) => c.id === 'hfp-mic-trap');
    byId('vital-hfp').textContent = hfpCheck?.status === 'warn' ? 'Call-mode risk during probe' : hfpCheck?.status === 'ok' ? 'Routing checked' : 'Routing unverified';
    byId('vital-sr').textContent = report.metrics.sampleRate ? `${report.metrics.sampleRate} Hz` : 'Not started';
    byId('vital-latency').textContent =
        report.metrics.outputLatencyMs !== null
            ? `Out ${report.metrics.outputLatencyMs} ms`
            : report.metrics.baseLatencyMs !== null
                ? `Base ${report.metrics.baseLatencyMs} ms`
                : 'Latency: —';
    // Top findings (max 3)
    const findingsEl = byId('dash-findings');
    findingsEl.innerHTML = '';
    const prioritized = [...report.checks]
        .sort((a, b) => ({ issue: 0, warn: 1, info: 2, ok: 3 })[a.status] - ({ issue: 0, warn: 1, info: 2, ok: 3 })[b.status])
        .slice(0, 3);
    for (const c of prioritized) {
        const row = document.createElement('div');
        row.className = 'finding-row';
        const dot = document.createElement('span');
        dot.className = `status-dot ${c.status}`;
        const body = document.createElement('div');
        const t = document.createElement('strong');
        t.textContent = c.title;
        const p = document.createElement('p');
        p.textContent = c.summary;
        body.append(t, p);
        row.append(dot, body);
        findingsEl.appendChild(row);
    }
}
export function getObservations() {
    return {
        speaker: byId('obs-speaker').value,
        modeOff: byId('obs-mode-off').value,
        modeAnc: byId('obs-mode-anc').value,
        callSide: byId('obs-call-side').value,
        separateMic: byId('obs-separate-mic').value,
        bass: byId('obs-bass').value,
        micSide: byId('obs-mic-side').value,
        resetTried: byId('obs-reset').value,
        failsSecondDevice: byId('obs-second-device').value
    };
}
export function renderFaultVerdict() {
    const verdict = classifyFault(state.lastReport, getObservations());
    const badgeLevel = verdict.category === 'no-fault-detected'
        ? 'ok'
        : verdict.category === 'inconclusive'
            ? 'info'
            : verdict.confidence === 'high'
                ? 'issue'
                : 'warn';
    setPill(byId('fault-badge'), `${verdict.confidence.charAt(0).toUpperCase()}${verdict.confidence.slice(1)} confidence`, badgeLevel);
    byId('fault-title').textContent = verdict.title;
    const symptom = byId('reported-symptom');
    symptom.hidden = verdict.category !== 'listening-symptom';
    symptom.textContent = verdict.evidence.join(' ');
    byId('fault-summary').textContent = verdict.summary;
    const evEl = byId('fault-evidence');
    evEl.innerHTML = '';
    for (const line of verdict.evidence) {
        const li = document.createElement('li');
        li.textContent = line;
        evEl.appendChild(li);
    }
    const stEl = byId('fault-steps');
    stEl.innerHTML = '';
    for (const step of verdict.nextSteps) {
        const li = document.createElement('li');
        li.textContent = step;
        stEl.appendChild(li);
    }
}
export function buildExportReport() {
    if (!state.lastReport)
        return null;
    const observations = getObservations();
    return {
        ...state.lastReport,
        observations,
        faultAssessment: classifyFault(state.lastReport, observations)
    };
}
export function renderDiagnosis(report) {
    byId('device-profile-name').textContent = report.profile.name;
    byId('rule-version').textContent = report.ruleVersion;
    byId('diag-timestamp').textContent = `Checked ${new Date(report.timestamp).toLocaleTimeString()}`;
    const { measuredCount, totalMeasurable } = report.coverage;
    const score = report.score === null ? 'Incomplete' : `${STATUS_LABELS[report.overall]} · ${report.score}/100`;
    setPill(byId('diag-overall'), `${score} · ${measuredCount}/${totalMeasurable} checks`, report.score === null ? 'info' : report.overall);
    renderFaultVerdict();
    const changesEl = byId('diag-changes');
    if (report.changesSinceLastRun && report.changesSinceLastRun.length > 0) {
        changesEl.hidden = false;
        changesEl.textContent = `Since last run: ${report.changesSinceLastRun.join(' · ')}`;
    }
    else {
        changesEl.hidden = true;
    }
    const checksEl = byId('diag-checks');
    checksEl.innerHTML = '';
    for (const c of report.checks) {
        const card = document.createElement('div');
        card.className = 'check-item';
        const head = document.createElement('div');
        head.className = 'check-head';
        const dot = document.createElement('span');
        dot.className = `status-dot ${c.status}`;
        const title = document.createElement('strong');
        title.textContent = c.title;
        const summary = document.createElement('p');
        summary.textContent = c.summary;
        head.append(dot, title);
        card.append(head, summary);
        checksEl.appendChild(card);
    }
    const issuesEl = byId('known-issues-list');
    issuesEl.innerHTML = '';
    for (const issue of report.profile.knownIssues) {
        const li = document.createElement('li');
        li.textContent = issue;
        issuesEl.appendChild(li);
    }
    const limitsEl = byId('assumptions-list');
    limitsEl.innerHTML = '';
    for (const item of report.assumptions) {
        const li = document.createElement('li');
        li.textContent = item;
        limitsEl.appendChild(li);
    }
}
function renderSparkline(entries) {
    const box = byId('dash-sparkline');
    box.innerHTML = '';
    const recent = [...entries].slice(0, 12).reverse();
    if (recent.length === 0) {
        const p = document.createElement('p');
        p.className = 'muted';
        p.textContent = 'Run checks to create a baseline for this output.';
        box.appendChild(p);
        byId('trend-avg').textContent = '—';
        byId('trend-count').textContent = '0';
        byId('trend-last').textContent = '—';
        setPill(byId('trend-delta'), 'No history', 'info');
        return;
    }
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 320 72');
    svg.style.width = '100%';
    svg.style.height = '100%';
    const pts = recent.map((e, i) => {
        const x = recent.length === 1 ? 160 : 12 + (i / (recent.length - 1)) * 296;
        const y = 62 - (Math.max(0, Math.min(100, e.score)) / 100) * 50;
        return { x, y, score: e.score, timestamp: e.timestamp };
    });
    if (pts.length > 1) {
        const line = document.createElementNS(svgNS, 'polyline');
        line.setAttribute('fill', 'none');
        line.setAttribute('stroke', '#167669');
        line.setAttribute('stroke-width', '2');
        line.setAttribute('points', pts.map((p) => `${p.x},${p.y}`).join(' '));
        svg.appendChild(line);
    }
    for (const p of pts) {
        const c = document.createElementNS(svgNS, 'circle');
        c.setAttribute('cx', String(p.x));
        c.setAttribute('cy', String(p.y));
        c.setAttribute('r', '3.5');
        c.setAttribute('fill', p.score >= 85 ? '#167669' : p.score >= 65 ? '#f59e0b' : '#ef4444');
        const tip = document.createElementNS(svgNS, 'title');
        tip.textContent = `${p.score}/100 · ${new Date(p.timestamp).toLocaleString()}`;
        c.appendChild(tip);
        svg.appendChild(c);
    }
    box.appendChild(svg);
    const avg = Math.round(recent.reduce((sum, e) => sum + e.score, 0) / recent.length);
    byId('trend-avg').textContent = `${avg}/100`;
    byId('trend-count').textContent = String(entries.length);
    byId('trend-last').textContent = new Date(entries[0].timestamp).toLocaleTimeString();
    if (recent.length >= 2) {
        const delta = recent[recent.length - 1].score - recent[0].score;
        setPill(byId('trend-delta'), delta === 0 ? 'Stable' : `${delta > 0 ? '+' : ''}${delta} pts`, delta < 0 ? 'warn' : 'ok');
    }
    else {
        setPill(byId('trend-delta'), 'Baseline', 'info');
    }
}
export function renderHistory() {
    const filterSelect = byId('history-filter');
    const prevFilter = filterSelect.value || 'all';
    const devices = Array.from(new Set(state.history.map((h) => h.outputLabel || h.profileName)));
    filterSelect.innerHTML = '';
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'All Devices';
    filterSelect.appendChild(allOpt);
    for (const d of devices) {
        const opt = document.createElement('option');
        opt.value = d;
        opt.textContent = d;
        filterSelect.appendChild(opt);
    }
    filterSelect.value = devices.includes(prevFilter) ? prevFilter : 'all';
    const items = filterSelect.value === 'all'
        ? state.history
        : state.history.filter((h) => (h.outputLabel || h.profileName) === filterSelect.value);
    const activeRule = state.lastReport?.ruleVersion ?? RULE_VERSION;
    const current = state.history.filter(h => h.deviceKey === state.lastReport?.deviceKey &&
        h.ruleVersion === activeRule &&
        h.metrics?.formatSource === state.lastReport?.metrics.formatSource);
    const headCount = current[0]?.coverage?.measuredCount;
    renderSparkline(headCount === undefined ? [] : current.filter(h => h.coverage?.measuredCount === headCount));
    byId('btn-clear-history').disabled = state.history.length === 0;
    const listEl = byId('history-list');
    listEl.innerHTML = '';
    if (items.length === 0) {
        const p = document.createElement('p');
        p.className = 'muted';
        p.textContent = 'No diagnostic snapshots recorded yet.';
        listEl.appendChild(p);
        return;
    }
    for (const h of items) {
        const card = document.createElement('div');
        card.className = 'history-card';
        const score = document.createElement('div');
        score.className = `history-score ${h.overall}`;
        score.textContent = String(h.score ?? '—');
        const main = document.createElement('div');
        main.className = 'history-main';
        const title = document.createElement('strong');
        title.textContent = h.outputLabel || h.profileName;
        const meta = document.createElement('p');
        const sr = h.metrics?.sampleRate ? `${h.metrics.sampleRate} Hz` : 'SR —';
        meta.textContent = `${new Date(h.timestamp).toLocaleString()} · ${h.metrics?.formatSource ?? "Browser"} · ${sr} · ${h.coverage?.measuredCount ?? 0}/${h.coverage?.totalMeasurable ?? 7} probes${h.ruleVersion === activeRule ? '' : ' · Earlier scoring rules'}`;
        main.append(title, meta);
        if (h.changes && h.changes.length > 0) {
            const ch = document.createElement('div');
            ch.className = 'history-changes';
            ch.textContent = `Δ ${h.changes.join(' · ')}`;
            main.appendChild(ch);
        }
        const badge = document.createElement('span');
        setPill(badge, STATUS_LABELS[h.overall], h.overall);
        card.append(score, main, badge);
        listEl.appendChild(card);
    }
}
// --- EQ & Presets ---
export function renderEqSliders() {
    const container = byId('eq-sliders');
    container.innerHTML = '';
    state.eqBands.forEach((freq, idx) => {
        const band = document.createElement('div');
        band.className = 'fader-band';
        const initial = state.gainsDb[idx] ?? 0;
        const gain = document.createElement('span');
        gain.className = 'fader-gain';
        gain.textContent = `${initial > 0 ? '+' : ''}${initial.toFixed(1)}`;
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.className = 'fader-slider';
        slider.min = '-12';
        slider.max = '12';
        slider.step = '0.1';
        slider.setAttribute('aria-label', `${freq} Hz gain in dB`);
        slider.value = String(initial);
        slider.addEventListener('input', () => {
            const g = Number(slider.value);
            state.gainsDb[idx] = g;
            gain.textContent = `${g > 0 ? '+' : ''}${g.toFixed(1)}`;
            applyEqToGraph();
        });
        const label = document.createElement('span');
        label.className = 'fader-freq';
        label.textContent = formatFreq(freq);
        band.append(gain, slider, label);
        container.appendChild(band);
    });
    byId('preamp-slider').value = String(state.preampDb);
    byId('preamp-val').textContent = formatDb(state.preampDb);
    byId('balance-slider').value = String(state.balance);
    byId('balance-val').textContent = formatBalance(state.balance);
}
export function renderPresetSelect() {
    const select = byId('preset-select');
    select.innerHTML = '';
    for (const p of state.presets) {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.builtin ? p.name : `★ ${p.name}`;
        select.appendChild(opt);
    }
    if (state.presets.some((p) => p.id === state.activePresetId)) {
        select.value = state.activePresetId;
    }
    else if (state.presets.length > 0) {
        state.activePresetId = state.presets[0].id;
        select.value = state.activePresetId;
    }
    const current = state.presets.find((p) => p.id === state.activePresetId);
    byId('btn-delete-preset').disabled = !current || current.builtin;
}
export function renderConnectCapabilities() {
    const container = byId('connect-capabilities');
    container.innerHTML = '';
    const hasMedia = Boolean(navigator.mediaDevices?.enumerateDevices);
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const hasSink = typeof AudioCtx?.prototype?.setSinkId === 'function';
    const hasBle = Boolean(navigator.bluetooth);
    const items = [
        {
            title: 'Secure Context',
            status: window.isSecureContext ? 'ok' : 'issue',
            detail: window.isSecureContext ? 'localhost / HTTPS ready.' : 'Open via https:// or http://localhost.'
        },
        {
            title: 'Audio Device API',
            status: hasMedia ? 'ok' : 'issue',
            detail: hasMedia ? 'Supported in this browser.' : 'Unavailable — use desktop Chrome/Edge.'
        },
        {
            title: 'In-Page Output Switcher',
            status: hasSink ? 'ok' : 'warn',
            detail: hasSink ? 'AudioContext.setSinkId supported.' : 'Switch outputs in OS Bluetooth settings.'
        },
        {
            title: 'Web Bluetooth (BLE)',
            status: hasBle ? 'ok' : 'warn',
            detail: hasBle ? 'Ready for BLE GATT accessories only.' : 'Unavailable (use desktop Chrome/Edge).'
        }
    ];
    for (const item of items) {
        const card = document.createElement('div');
        card.className = 'check-item';
        const head = document.createElement('div');
        head.className = 'check-head';
        const dot = document.createElement('span');
        dot.className = `status-dot ${item.status}`;
        const title = document.createElement('strong');
        title.textContent = item.title;
        const detail = document.createElement('p');
        detail.textContent = item.detail;
        head.append(dot, title);
        card.append(head, detail);
        container.appendChild(card);
    }
}
