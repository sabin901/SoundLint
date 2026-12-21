// SoundLint shared frontend state, types, constants, and pure helpers.
import { BUILTIN_PRESETS, EQ_BANDS } from './engine.mjs';
export const LS_PRESETS_KEY = 'wd:custom-presets';
export const LS_HISTORY_KEY = 'wd:diagnostics-history';
export const MAX_LOCAL_HISTORY = 50;
export const MAX_CUSTOM_PRESETS = 100;
export function readLocalArray(key) {
    try {
        const raw = window.localStorage.getItem(key);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    }
    catch {
        return [];
    }
}
export function writeLocalArray(key, items) {
    try {
        window.localStorage.setItem(key, JSON.stringify(items));
        return true;
    }
    catch {
        return false;
    }
}
export const state = {
    backendOnline: false,
    activeView: 'dashboard',
    eqBands: [...EQ_BANDS],
    presets: [...BUILTIN_PRESETS],
    activePresetId: 'balanced-reference',
    eqEnabled: true,
    preampDb: -2,
    gainsDb: [1.5, 1, 0, -0.5, 0, 0.5, 1, 0.5, -0.5, -1],
    balance: 0,
    outputLabel: '',
    inputLabel: '',
    outputGroupId: '',
    inputGroupId: '',
    lastReport: null,
    history: [],
    audioCtx: null,
    preampNode: null,
    filters: [],
    curveFilters: [],
    balanceLeftNode: null,
    balanceRightNode: null,
    balanceMergerNode: null,
    limiterNode: null,
    eqPathGain: null,
    bypassPathGain: null,
    analyserNode: null,
    mediaSourceNode: null,
    activeTestStop: null,
    fileObjectUrl: null,
    spectrumRaf: null,
    historyReqId: 0
};
export const STATUS_LABELS = {
    ok: 'No measured issues',
    warn: 'Attention',
    issue: 'Issue Found',
    info: 'Info'
};
export function byId(id) {
    const el = document.getElementById(id);
    if (!el)
        throw new Error(`Missing required element #${id}`);
    return el;
}
export function formatFreq(hz) {
    return hz >= 1000 ? `${hz / 1000}k` : `${hz}`;
}
export function formatDb(db) {
    const clean = Math.abs(db) < 0.05 ? 0 : db;
    return `${clean > 0 ? '+' : ''}${clean.toFixed(1)} dB`;
}
export function formatBalance(val) {
    if (val === 0)
        return 'Center';
    return val < 0 ? `L ${Math.round(Math.abs(val) * 100)}%` : `R ${Math.round(val * 100)}%`;
}
export function dbToLinear(db) {
    return Math.pow(10, db / 20);
}
export function setPill(el, text, level) {
    el.textContent = text;
    el.className = `pill pill-${level}`;
}
export async function readJsonSafe(res) {
    try {
        const parsed = await res.json();
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? parsed
            : {};
    }
    catch {
        return {};
    }
}
