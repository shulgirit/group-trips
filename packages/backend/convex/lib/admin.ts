import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** Every admin change leaves one row here (who, what, on which id, a short human detail). */
export async function audit(ctx: MutationCtx & { admin: Doc<"users"> }, action: string, target: string, detail?: string) {
  await ctx.db.insert("adminAudit", {
    adminId: ctx.admin._id,
    action,
    target,
    ...(detail ? { detail: detail.slice(0, 500) } : {}),
    createdAt: Date.now(),
  });
}

export const DAY_MS = 86_400_000;
export const dayKey = (at: number) => new Date(at).toISOString().slice(0, 10);
export const addDays = (day: string, days: number) => dayKey(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS);

/** USD per 1M tokens. An ESTIMATE for the dashboard only; editable in the panel under this appConfig key. */
export const MODEL_PRICES_KEY = "admin.model_prices";
export type ModelPrices = Record<string, { input: number; output: number }>;
export const DEFAULT_MODEL_PRICES: ModelPrices = {
  "gpt-5.1": { input: 1.25, output: 10 },
  "gpt-5": { input: 1.25, output: 10 },
  "gpt-5-mini": { input: 0.25, output: 2 },
  "gpt-4.1": { input: 2, output: 8 },
  "gpt-4.1-mini": { input: 0.4, output: 1.6 },
  default: { input: 1.25, output: 10 },
};

export async function modelPrices(ctx: QueryCtx): Promise<ModelPrices> {
  const row = await ctx.db.query("appConfig").withIndex("by_key", (q) => q.eq("key", MODEL_PRICES_KEY)).unique();
  const value = row?.value as unknown;
  if (!Array.isArray(value)) return DEFAULT_MODEL_PRICES;
  // Stored as [{model, input, output}] (Convex field names must be plain ASCII, so no model-keyed object)
  const out: ModelPrices = { ...DEFAULT_MODEL_PRICES };
  for (const item of value as { model?: unknown; input?: unknown; output?: unknown }[]) {
    if (typeof item?.model === "string" && typeof item.input === "number" && typeof item.output === "number") {
      out[item.model] = { input: item.input, output: item.output };
    }
  }
  return out;
}

export function runCost(prices: ModelPrices, model: string, promptTokens: number, completionTokens: number): number {
  const exact = prices[model];
  // "gpt-5.1-2025-11-13" → "gpt-5.1"
  const prefix =
    exact ??
    Object.entries(prices)
      .filter(([name]) => name !== "default" && model.startsWith(name))
      .sort((a, b) => b[0].length - a[0].length)[0]?.[1];
  const price = prefix ?? prices.default ?? DEFAULT_MODEL_PRICES.default;
  return (promptTokens * price.input + completionTokens * price.output) / 1_000_000;
}
