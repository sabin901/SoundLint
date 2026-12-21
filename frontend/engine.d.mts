export type StatusLevel = 'ok' | 'warn' | 'issue' | 'info';

export interface EnginePreset {
  id: string;
  name: string;
  builtin: boolean;
  targetDevice?: string;
  preampDb: number;
  gainsDb: number[];
  balance?: number;
  description?: string;
}

export interface EngineProfile {
  id: string;
  name: string;
  family: string;
  formFactor: string;
  matchedLabel: string;
  knownIssues: string[];
  bluetoothBatteryNote: string;
  defaultPresetId: string;
}

export interface EngineCheck {
  id: string;
  title: string;
  status: StatusLevel;
  summary: string;
  measured?: Record<string, unknown>;
}

export interface EngineMetrics {
  formatSource: string;
  sampleRate: number | null;
  outputChannels: number | null;
  browserRate?: number | null;
  browserChannels?: number | null;
  baseLatencyMs: number | null;
  outputLatencyMs: number | null;
  inputSampleRate: number | null;
  bleBatteryPct: number | null;
  bleFirmware: string | null;
  micNoiseFloorDb: number | null;
  clockJitterMs: number | null;
}

export interface EngineDiagnosticReport {
  scoreBreakdown: { id: string; delta: number; reason: string }[];
  ruleVersion: string;
  timestamp: string;
  deviceKey: string;
  score: number | null;
  coverage: { measuredCount: number; totalMeasurable: number };
  overall: StatusLevel;
  issueCount: number;
  warnCount: number;
  profile: EngineProfile;
  checks: EngineCheck[];
  metrics: EngineMetrics;
  assumptions: string[];
  changesSinceLastRun?: string[];
}

export const RULE_VERSION: string;
export const EQ_BANDS: number[];
export const BUILTIN_PRESETS: EnginePreset[];

export function validatePresetInput(body: unknown): {
  ok: boolean;
  error?: string;
  value?: {
    name: string;
    targetDevice: string;
    preampDb: number;
    gainsDb: number[];
    balance: number;
  };
};

export function diagnoseSession(input: Record<string, unknown>): EngineDiagnosticReport;

export function diffDiagnosticReports(
  prev: {
    deviceKey?: string;
    ruleVersion?: string;
    score?: number | null;
    coverage?: { measuredCount: number; totalMeasurable: number };
    metrics?: Partial<EngineMetrics>;
  } | null,
  curr: EngineDiagnosticReport
): string[];

export function parseAutoEqTxt(text: string): {
  ok: boolean;
  error?: string;
  value?: {
    preampDb: number;
    gainsDb: number[];
    filtersMapped: number;
  };
};

export function classifyFault(
  report: EngineDiagnosticReport | null,
  observations: Record<string, string>
): {
  ruleVersion: string;
  category: string;
  confidence: 'low' | 'medium' | 'high';
  title: string;
  summary: string;
  evidence: string[];
  nextSteps: string[];
};

export const LISTENING_PROFILES: Record<string, Record<string, [string, string][]>>;

export function listeningScore(profile: string, ratings: Record<string, number>): {
  method: string;
  profile: string;
  groups: { name: string; completed: number; score: number | null; items: { label: string; rating: number | null; points: number | null }[] }[];
  score: number | null;
};

export function matchDeviceProfile(label?: string): EngineProfile;

export function formatTextSummary(
  report: EngineDiagnosticReport | null,
  verdict: { title: string; confidence: 'low' | 'medium' | 'high'; evidence: string[] } | null
): string;
