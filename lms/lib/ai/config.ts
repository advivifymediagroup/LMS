// AI settings that change only with a deploy. Kill switches and spend caps live in AgentSetting (Admin).
// No imports: node --test loads this file directly.

/** Pinned model names. Change only after re-running the eval set (docs/ai-design-note.md). */
export const MODELS = { main: "claude-opus-5-5" } as const;

/** Agents that exist. An agent also needs an enabled AgentSetting row before it answers. */
export const AGENTS = { ask: "Ask Advivify", meetings: "Meeting notes" } as const;
export type AgentName = keyof typeof AGENTS;

/** US dollars per million tokens. Unknown models (e.g. a server-side fallback) are costed at the main model's price. */
const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
};

export type Usage = { input: number; output: number; cacheRead: number; cacheWrite: number };

/** Cost of one call. Cache writes bill at 1.25x input (5-minute cache). */
export function costUsd(model: string, u: Usage): number {
  const p = PRICES[model] ?? PRICES[MODELS.main];
  return (u.input * p.input + u.output * p.output + u.cacheRead * p.cacheRead + u.cacheWrite * p.input * 1.25) / 1e6;
}

/** First instant of the current month, UTC. Spend caps reset here. */
export const monthStart = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

/** Why an agent can't answer right now, or null if it can. */
export function blockedReason(s: { hasKey: boolean; enabled: boolean; spentUsd: number; capUsd: number }): string | null {
  if (!s.hasKey || !s.enabled) return "This AI feature is switched off.";
  if (s.spentUsd >= s.capUsd) return "This AI feature has reached its monthly limit.";
  return null;
}
