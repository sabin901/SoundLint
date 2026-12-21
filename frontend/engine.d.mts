export const RULE_VERSION: string;
export const EQ_BANDS: number[];
export const BUILTIN_PRESETS: Array<{
  id: string;
  name: string;
  builtin: boolean;
  targetDevice?: string;
  preampDb: number;
  gainsDb: number[];
  balance?: number;
  description?: string;
}>;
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
export function diagnoseSession(input: Record<string, unknown>): Record<string, unknown>;
export function diffDiagnosticReports(
  prev: Record<string, unknown> | null,
  curr: Record<string, unknown>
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
  report: Record<string, unknown> | null,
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
  groups: {name: string; completed: number; score: number | null; items: {label: string; rating: number | null; points: number | null}[]}[];
  score: number | null;
};
export function matchDeviceProfile(label: string): {formFactor: string};
