import type { LanguageModel } from 'ai';
import type { VisualAnalyzer } from './visual-analyzer.interface';
import { MockVisualAnalyzer } from './mock-visual-analyzer';
import { ClaudeVisualAnalyzer } from './claude-visual-analyzer';

export * from './visual-analyzer.interface';
export * from './mock-visual-analyzer';
export * from './claude-visual-analyzer';
export * from './vision-guardrails';
export * from './vision-profile-patch';

export type VisionProviderKind = 'claude' | 'mock';

type Env = Record<string, string | undefined>;

/** True when Vercel AI Gateway credentials are available (API key or Vercel OIDC). */
export function hasGatewayCredentials(env: Env = process.env): boolean {
  return Boolean(env.AI_GATEWAY_API_KEY?.trim() || env.VERCEL_OIDC_TOKEN?.trim());
}

export interface CreateVisualAnalyzerOptions {
  env?: Env;
  /** Force a provider regardless of env (tests / diagnostics). */
  force?: VisionProviderKind;
  /** Model override passed to the Claude analyzer (e.g. a mock model in tests). */
  model?: LanguageModel;
}

/**
 * Returns the Claude analyzer when AI Gateway credentials are present,
 * otherwise the development mock. Check `analyzer.providerName` (or
 * `result.metadata.isMock`) to see which one ran.
 */
export function createVisualAnalyzer(options: CreateVisualAnalyzerOptions = {}): VisualAnalyzer & {
  readonly kind: VisionProviderKind;
} {
  const kind: VisionProviderKind = options.force ?? (hasGatewayCredentials(options.env) ? 'claude' : 'mock');
  const analyzer: VisualAnalyzer =
    kind === 'claude' ? new ClaudeVisualAnalyzer({ model: options.model }) : new MockVisualAnalyzer();
  return Object.assign(analyzer, { kind });
}
