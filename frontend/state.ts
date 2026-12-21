// SoundLint shared frontend state, types, constants, and pure helpers.

import {
  BUILTIN_PRESETS,
  EQ_BANDS,
  type EngineDiagnosticReport,
  type EngineMetrics,
  type EnginePreset,
  type EngineProfile,
  type StatusLevel
} from './engine.mjs';

export const LS_PRESETS_KEY = 'wd:custom-presets';
export const LS_HISTORY_KEY = 'wd:diagnostics-history';
export const MAX_LOCAL_HISTORY = 50;
export const MAX_CUSTOM_PRESETS = 100;

export type { StatusLevel };
export type ViewId = 'dashboard' | 'diagnose' | 'listen' | 'customize' | 'history' | 'reviews';
export type Preset = EnginePreset;
export type DeviceProfile = EngineProfile;
export type DiagnosticMetrics = EngineMetrics;
export type DiagnosticReport = EngineDiagnosticReport;
export type DiagnosticCheck = EngineDiagnosticReport['checks'][number];

export interface RoutedContext extends AudioContext {
  readonly sinkId?: string;
  setSinkId?(id: string): Promise<void>;
}

export interface HistorySnapshot {
  ruleVersion?: string;
  id: string;
  timestamp: string;
  deviceKey: string;
  profileId: string;
  profileName: string;
  outputLabel: string;
  score: number;
  overall: StatusLevel;
  issueCount: number;
  warnCount: number;
  coverage: { measuredCount: number; totalMeasurable: number };
  metrics: DiagnosticMetrics;
  changes: string[];
}

export interface HealthResponse {
  ok: boolean;
  ruleVersion: string;
  eqBands: number[];
}

export interface PresetsResponse { presets: Preset[]; }
export interface HistoryResponse { history: HistorySnapshot[]; }

export interface BluetoothCharacteristicLike { readValue(): Promise<DataView>; }
export interface BluetoothServiceLike { getCharacteristic(name: string): Promise<BluetoothCharacteristicLike>; }
export interface BluetoothServerLike {
  getPrimaryService(name: string): Promise<BluetoothServiceLike>;
  disconnect?(): void;
}
export interface BluetoothDeviceLike {
  name?: string;
  gatt: { connect(): Promise<BluetoothServerLike>; disconnect?(): void };
}
export interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: {
    requestDevice(options: { acceptAllDevices: boolean; optionalServices: string[] }): Promise<BluetoothDeviceLike>;
  };
}

export function readLocalArray<T>(key: string): T[] {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function writeLocalArray<T>(key: string, items: T[]): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
}

export interface AppState {
  backendOnline: boolean;
  activeView: ViewId;
  eqBands: number[];
  presets: Preset[];
  activePresetId: string;
  eqEnabled: boolean;
  preampDb: number;
  gainsDb: number[];
  balance: number;
  outputLabel: string;
  inputLabel: string;
  outputGroupId: string;
  inputGroupId: string;
  lastReport: DiagnosticReport | null;
  history: HistorySnapshot[];
  audioCtx: AudioContext | null;
  preampNode: GainNode | null;
  filters: BiquadFilterNode[];
  curveFilters: BiquadFilterNode[];
  balanceLeftNode: GainNode | null;
  balanceRightNode: GainNode | null;
  balanceMergerNode: ChannelMergerNode | null;
  limiterNode: DynamicsCompressorNode | null;
  eqPathGain: GainNode | null;
  bypassPathGain: GainNode | null;
  analyserNode: AnalyserNode | null;
  mediaSourceNode: MediaElementAudioSourceNode | null;
  activeTestStop: (() => void) | null;
  fileObjectUrl: string | null;
  spectrumRaf: number | null;
  historyReqId: number;
}

export const state: AppState = {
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

export const STATUS_LABELS: Record<StatusLevel, string> = {
  ok: 'No measured issues',
  warn: 'Attention',
  issue: 'Issue Found',
  info: 'Info'
};

export function byId<T extends Element = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as unknown as T;
}

export function formatFreq(hz: number): string {
  return hz >= 1000 ? `${hz / 1000}k` : `${hz}`;
}

export function formatDb(db: number): string {
  const clean = Math.abs(db) < 0.05 ? 0 : db;
  return `${clean > 0 ? '+' : ''}${clean.toFixed(1)} dB`;
}

export function formatBalance(val: number): string {
  if (val === 0) return 'Center';
  return val < 0 ? `L ${Math.round(Math.abs(val) * 100)}%` : `R ${Math.round(val * 100)}%`;
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export function setPill(el: HTMLElement, text: string, level: StatusLevel): void {
  el.textContent = text;
  el.className = `pill pill-${level}`;
}

export async function readJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    const parsed: unknown = await res.json();
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

