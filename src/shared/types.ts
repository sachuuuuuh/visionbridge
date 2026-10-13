// Shared type definitions used by the server, MCP server, and (via copy) the client.

export type ProviderProtocol = 'openai-compatible' | 'anthropic' | 'gemini';

export interface ProviderProfile {
  id: string;
  name: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  endpointPath?: string; // optional override e.g. /chat/completions
  headers?: Record<string, string>; // non-sensitive extra headers
  timeoutMs: number;
  maxOutputTokens: number;
  imageDetail?: 'low' | 'high' | 'auto';
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ImageInputState = 'supported' | 'unsupported' | 'unknown';
export type CapabilityTest =
  | { kind: 'credentials'; ok: boolean; at: string; detail?: string }
  | { kind: 'text'; ok: boolean; at: string; detail?: string }
  | { kind: 'vision'; ok: boolean; at: string; detail?: string };

export interface ModelProfile {
  id: string;
  displayName: string;
  providerId: string;
  modelId: string;
  role: 'vision-reviewer' | 'text-analyst' | 'coding' | 'general';
  parameters?: Record<string, unknown>;
  imageInput: ImageInputState;
  visionVerified: boolean;
  lastSuccessfulTest?: string;
  lastError?: string;
  notes?: string;
  tests: CapabilityTest[];
  createdAt: string;
}

export type ReviewMode =
  | 'visual-audit'
  | 'ui-ux'
  | 'bug-hunt'
  | 'responsive'
  | 'before-after'
  | 'reference'
  | 'design-consistency'
  | 'text-visibility';

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface Finding {
  title: string;
  severity: Severity;
  category: string;
  region?: string;
  description: string;
  evidence?: string;
  confidence?: 'high' | 'medium' | 'low';
  whyItMatters?: string;
  recommendation: string;
  implementationHint?: string;
  selector?: string;
}

export interface ReviewReport {
  id: string;
  runId: string;
  createdAt: string;
  mode: ReviewMode;
  instructions?: string;
  labels?: { page?: string; viewport?: string; source?: string };
  modelProfileId: string;
  providerId: string;
  providerName: string;
  modelId: string;
  summary: string;
  topFindings: string[];
  findings: Finding[];
  strengths: string[];
  nextSteps: string[];
  limitations: string[];
  rawText?: string;
  usage?: { inputTokens?: number; outputTokens?: number };
  durationMs: number;
  ok: boolean;
  error?: string;
}

export type WorkflowStageId =
  | 'source'
  | 'capture'
  | 'preprocess'
  | 'model'
  | 'request'
  | 'response'
  | 'parse'
  | 'report'
  | 'mcp'
  | 'followup';

export type RunStatus = 'idle' | 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'timed-out';
export type StageStatus =
  | 'pending'
  | 'skipped'
  | 'queued'
  | 'running'
  | 'waiting-for-provider'
  | 'receiving-response'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface StageInfo {
  id: WorkflowStageId;
  label: string;
  status: StageStatus;
  startedAt?: string;
  endedAt?: string;
  durationMs?: number;
  detail?: Record<string, unknown>;
  error?: string;
}

export type TriggerSource = 'dashboard' | 'mcp' | 'cli' | 'followup';

export interface RunInfo {
  id: string;
  startedAt: string;
  endedAt?: string;
  trigger: TriggerSource;
  kind: 'review' | 'compare' | 'capture' | 'capture-review' | 'test';
  status: RunStatus;
  sourceLabel?: string;
  modelProfileIds: string[];
  findingsCount: number;
  failureSummary?: string;
}

export interface FlowEvent {
  id: string;
  runId: string;
  ts: string;
  source: 'config' | 'credentials' | 'image' | 'provider' | 'capture' | 'review' | 'compare' | 'mcp' | 'server' | 'security';
  type: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  status?: string;
  durationMs?: number;
  meta?: Record<string, unknown>;
  error?: string;
}

export interface Settings {
  retention: {
    keepScreenshots: boolean;
    keepReports: boolean;
    maxRuns: number;
    maxEventsPerRun: number;
  };
  privacy: {
    providerConsent: Record<string, boolean>; // providerId -> user consented to image transmission
  };
  allowedDirectories: string[];
  trustedCaptureHosts: string[]; // e.g. localhost, 127.0.0.1
  allowPrivateNetworks: boolean;
  image: { maxDimension: number; jpegQuality: number; maxBytes: number };
  concurrency: { maxParallelProviderCalls: number };
  defaultVisionModelProfileId?: string;
  capture: { waitStrategy: 'load' | 'domcontentloaded' | 'networkidle'; extraDelayMs: number; timeoutMs: number };
  logging: { level: 'debug' | 'info' | 'warn' | 'error' };
}

export const DEFAULT_SETTINGS: Settings = {
  retention: { keepScreenshots: false, keepReports: true, maxRuns: 500, maxEventsPerRun: 2000 },
  privacy: { providerConsent: {} },
  allowedDirectories: [],
  trustedCaptureHosts: ['localhost', '127.0.0.1', '::1'],
  allowPrivateNetworks: false,
  image: { maxDimension: 2048, jpegQuality: 85, maxBytes: 15 * 1024 * 1024 },
  concurrency: { maxParallelProviderCalls: 3 },
  capture: { waitStrategy: 'load', extraDelayMs: 0, timeoutMs: 30000 },
  logging: { level: 'info' },
};

// ---- IPC / dashboard event reporting (dashboard <-> MCP) ----
export interface McpIpcEvent {
  secret: string;
  event: Omit<FlowEvent, 'id' | 'ts'>;
}
