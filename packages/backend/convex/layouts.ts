import { type AnyBlock, canSee, type ScoreSource, sanitizeForClient, scoreboard, type TripRoleName } from "@together/shared/layout/index";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { fail, isAdmin, type TripAccess } from "./lib/authz";
import { tripMutation, tripQuery } from "./lib/functions";
import { findBlock, publishedLayout } from "./lib/layouts";

/**
 * Trip Layouts for members: the published layout of a trip, and the progress people keep in its blocks
 * (checklists, progress maps, bingo, quiz answers). Every rule comes from the published spec on the server —
 * never from arguments — so a stale or tampered client can't widen what it may do.
 */

/** The trip's published layout (quiz answers removed), or null = the default app. Live: a publish updates phones. */
export const forTrip = tripQuery({
  args: { renderer: v.optional(v.number()) },
  handler: async (ctx, { renderer }) => {
    const published = await publishedLayout(ctx, ctx.trip);
    if (!published) return null;
    // An app too old for this layout's block types keeps the default app rather than showing empty tabs
    if (renderer !== undefined && renderer < published.spec.minClientVersion) return null;
    return { layoutId: published.layout._id, version: published.version.version, spec: sanitizeForClient(published.spec) };
  },
});

// ─── block data ────────────────────────────────────────────────────

type Scope = "trip" | "family" | "user";
type Editors = "organizers" | "adults" | "everyone";
const TOGGLE_TYPES = ["checklist", "progressMap", "bingo"] as const;

interface BlockContext {
  block: AnyBlock;
  config: Record<string, unknown>;
  scope: Scope;
}

/** The block, from the trip's published layout, visible to this member. */
async function loadBlock(ctx: QueryCtx & TripAccess, blockId: string, types: readonly string[]): Promise<BlockContext> {
  const published = await publishedLayout(ctx, ctx.trip);
  const block = published ? findBlock(published.spec, blockId) : null;
  if (!block || !types.includes(block.type)) fail("not_found", "block");
  if (!canSee(block.visibleTo, ctx.member.role as TripRoleName)) fail("forbidden");
  const config = (block.config ?? {}) as Record<string, unknown>;
  const scope = (config.scope as Scope | undefined) ?? "user";
  return { block, config, scope };
}

/** Whose row this member writes: the trip's, their family's, or their own. */
function ownerKeyFor(scope: Scope, access: TripAccess): string {
  if (scope === "trip") return "trip";
  if (scope === "family") return access.member.familyId ?? `user:${access.user._id}`;
  return access.user._id;
}

/** Default editors: personal lists → everyone; family → everyone for bingo, adults otherwise; trip → organizers. */
function editorsOf({ block, config, scope }: BlockContext): Editors {
  if (config.editors) return config.editors as Editors;
  if (scope === "user") return "everyone";
  if (scope === "family") return block.type === "bingo" ? "everyone" : "adults";
  return "organizers";
}

function mayEdit(editors: Editors, member: Doc<"memberships">): boolean {
  if (editors === "everyone") return true;
  if (editors === "adults") return member.role !== "kid";
  return isAdmin(member);
}

/** Item / region / cell ids a toggle block accepts. */
function keysOf(block: AnyBlock, config: Record<string, unknown>): string[] {
  const list = (block.type === "checklist" ? config.items : block.type === "progressMap" ? config.regions : config.cells) as { id: string }[] | undefined;
  return (list ?? []).map((item) => item.id);
}

async function rowsOf(ctx: QueryCtx, tripId: Id<"trips">, blockId: string, ownerKey?: string) {
  return ctx.db
    .query("tripBlockData")
    .withIndex("by_trip_block", (q) => (ownerKey === undefined ? q.eq("tripId", tripId).eq("blockId", blockId) : q.eq("tripId", tripId).eq("blockId", blockId).eq("ownerKey", ownerKey)))
    .take(2000);
}

/**
 * What this member sees of one block: their rows (own / family / trip by the block's scope), who may edit, and for a
 * quiz the right answer of every question they already answered.
 */
export const blockState = tripQuery({
  args: { blockId: v.string() },
  handler: async (ctx, { blockId }) => {
    const context = await loadBlock(ctx, blockId, [...TOGGLE_TYPES, "quiz"]);
    const ownerKey = ownerKeyFor(context.scope, ctx);
    const rows = await rowsOf(ctx, ctx.tripId, blockId, ownerKey);
    const isQuiz = context.block.type === "quiz";
    const questions = isQuiz ? ((context.config.questions as { id: string; correct: number }[]) ?? []) : [];
    const entries = await Promise.all(
      rows.map(async (row) => {
        const value = (row.value ?? {}) as { done?: boolean; answer?: number; correct?: boolean; points?: number; byName?: string };
        return {
          key: row.key,
          done: Boolean(value.done),
          answer: typeof value.answer === "number" ? value.answer : null,
          correct: typeof value.correct === "boolean" ? value.correct : null,
          rightAnswer: isQuiz ? (questions.find((question) => question.id === row.key)?.correct ?? null) : null,
          points: typeof value.points === "number" ? value.points : 0,
          byName: typeof value.byName === "string" ? value.byName : null,
          photoUrl: row.photoStorageId ? await ctx.storage.getUrl(row.photoStorageId) : null,
          at: row.updatedAt,
        };
      })
    );
    return {
      scope: context.scope,
      canEdit: isQuiz ? true : mayEdit(editorsOf(context), ctx.member),
      canReset: isAdmin(ctx.member),
      entries,
    };
  },
});

async function insertOrReplace(
  ctx: MutationCtx & TripAccess & { tripId: Id<"trips"> },
  blockId: string,
  scope: Scope,
  ownerKey: string,
  key: string,
  value: unknown,
  photoStorageId?: Id<"_storage">
) {
  const existing = await ctx.db
    .query("tripBlockData")
    .withIndex("by_trip_block", (q) => q.eq("tripId", ctx.tripId).eq("blockId", blockId).eq("ownerKey", ownerKey).eq("key", key))
    .unique();
  if (existing?.photoStorageId && existing.photoStorageId !== photoStorageId) await ctx.storage.delete(existing.photoStorageId);
  const row = { tripId: ctx.tripId, blockId, scope, ownerKey, key, value, photoStorageId, updatedBy: ctx.user._id, updatedAt: Date.now() };
  if (existing) await ctx.db.replace(existing._id, row);
  else await ctx.db.insert("tripBlockData", row);
}

/** Tick / untick a checklist item, a progress-map section or a bingo cell (optionally with a photo). */
export const toggle = tripMutation({
  args: { blockId: v.string(), key: v.string(), done: v.boolean(), photoStorageId: v.optional(v.id("_storage")) },
  handler: async (ctx, { blockId, key, done, photoStorageId }) => {
    const context = await loadBlock(ctx, blockId, TOGGLE_TYPES);
    if (!mayEdit(editorsOf(context), ctx.member)) fail("forbidden");
    if (!keysOf(context.block, context.config).includes(key)) fail("invalid", "key");
    if (photoStorageId) {
      if (context.block.type !== "bingo" || !context.config.photo) fail("invalid", "photo");
      const meta = await ctx.db.system.get(photoStorageId);
      if (!meta?.contentType?.startsWith("image/") || meta.size > 8 * 1024 * 1024) {
        if (meta) await ctx.storage.delete(photoStorageId);
        fail("invalid", "photo");
      }
    }
    const ownerKey = ownerKeyFor(context.scope, ctx);
    if (!done) {
      const existing = await ctx.db
        .query("tripBlockData")
        .withIndex("by_trip_block", (q) => q.eq("tripId", ctx.tripId).eq("blockId", blockId).eq("ownerKey", ownerKey).eq("key", key))
        .unique();
      if (existing?.photoStorageId) await ctx.storage.delete(existing.photoStorageId);
      if (existing) await ctx.db.delete(existing._id);
      return null;
    }
    await insertOrReplace(ctx, blockId, context.scope, ownerKey, key, { done: true, byName: ctx.member.displayName }, photoStorageId);
    return null;
  },
});

/** Answer a quiz question once; the server scores it and reveals the right answer. Kids can play. */
export const answer = tripMutation({
  args: { blockId: v.string(), questionId: v.string(), answer: v.number() },
  handler: async (ctx, { blockId, questionId, answer: choice }) => {
    const context = await loadBlock(ctx, blockId, ["quiz"]);
    const question = ((context.config.questions as { id: string; options: unknown[]; correct: number; points?: number }[]) ?? []).find(
      (candidate) => candidate.id === questionId
    );
    if (!question) fail("invalid", "question");
    if (!Number.isInteger(choice) || choice < 0 || choice >= question.options.length) fail("invalid", "answer");
    const scope: Scope = context.scope === "family" ? "family" : "user";
    const ownerKey = ownerKeyFor(scope, ctx);
    const existing = await ctx.db
      .query("tripBlockData")
      .withIndex("by_trip_block", (q) => q.eq("tripId", ctx.tripId).eq("blockId", blockId).eq("ownerKey", ownerKey).eq("key", questionId))
      .unique();
    if (existing) fail("invalid", "already_answered");
    const correct = choice === question.correct;
    const points = correct ? (question.points ?? 10) : 0;
    await insertOrReplace(ctx, blockId, scope, ownerKey, questionId, { answer: choice, correct, points, byName: ctx.member.displayName });
    return { correct, rightAnswer: question.correct, points };
  },
});

/** Organizers clear a block's progress for everyone (start the game / trail again). */
export const reset = tripMutation({
  args: { blockId: v.string() },
  handler: async (ctx, { blockId }) => {
    if (!isAdmin(ctx.member)) fail("forbidden");
    await loadBlock(ctx, blockId, [...TOGGLE_TYPES, "quiz"]);
    return clearBlockData(ctx, ctx.tripId, blockId);
  },
});

export async function clearBlockData(ctx: MutationCtx, tripId: Id<"trips">, blockId: string): Promise<number> {
  const rows = await ctx.db
    .query("tripBlockData")
    .withIndex("by_trip_block", (q) => q.eq("tripId", tripId).eq("blockId", blockId))
    .take(4000);
  for (const row of rows) {
    if (row.photoStorageId) await ctx.storage.delete(row.photoStorageId);
    await ctx.db.delete(row._id);
  }
  return rows.length;
}

/** Scores across the leaderboard's quiz / bingo sources, by person or by family. */
export const leaderboard = tripQuery({
  args: { blockId: v.string() },
  handler: async (ctx, { blockId }) => {
    const published = await publishedLayout(ctx, ctx.trip);
    const block = published ? findBlock(published.spec, blockId) : null;
    if (!published || !block || block.type !== "leaderboard") fail("not_found", "block");
    if (!canSee(block.visibleTo, ctx.member.role as TripRoleName)) fail("forbidden");
    const config = (block.config ?? {}) as { sources?: string[]; groupBy?: "user" | "family"; limit?: number };
    const groupBy = config.groupBy ?? "user";

    const [members, families] = await Promise.all([
      ctx.db.query("memberships").withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId)).take(500),
      ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId)).take(100),
    ]);
    const familyOfUser = new Map(members.map((member) => [member.userId as string, member.familyId as string | undefined]));

    const sources: ScoreSource[] = [];
    const rows: { blockId: string; scope: Scope; ownerKey: string; key: string; value: unknown }[] = [];
    for (const sourceId of config.sources ?? []) {
      const source = findBlock(published.spec, sourceId);
      if (!source || (source.type !== "quiz" && source.type !== "bingo")) continue;
      const sourceConfig = (source.config ?? {}) as { size?: number; cells?: { id: string }[]; pointsPerCell?: number };
      sources.push({
        blockId: sourceId,
        type: source.type,
        size: sourceConfig.size,
        cellIds: sourceConfig.cells?.map((cell) => cell.id),
        pointsPerCell: sourceConfig.pointsPerCell,
      });
      for (const row of await rowsOf(ctx, ctx.tripId, sourceId)) {
        let ownerKey = row.ownerKey;
        // Personal scores roll up into families; family scores can't be split per person
        if (groupBy === "family" && row.scope === "user") ownerKey = familyOfUser.get(row.ownerKey) ?? "";
        if (groupBy === "user" && row.scope !== "user") ownerKey = "";
        if (ownerKey) rows.push({ blockId: row.blockId, scope: row.scope, ownerKey, key: row.key, value: row.value });
      }
    }
    // Bingo lines count per owner: after a family roll-up, two members' ticks of one cell count once
    const bingoIds = new Set(sources.filter((source) => source.type === "bingo").map((source) => source.blockId));
    const seen = new Set<string>();
    const unique = rows.filter((row) => {
      if (!bingoIds.has(row.blockId)) return true;
      const id = `${row.blockId}|${row.ownerKey}|${row.key}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    const board = scoreboard(unique, sources);

    const nameOf = (key: string) =>
      groupBy === "family"
        ? (families.find((family) => family._id === key)?.name ?? "")
        : (members.find((member) => member.userId === key)?.displayName ?? "");
    const colorOf = (key: string) => (groupBy === "family" ? (families.find((family) => family._id === key)?.color ?? null) : null);
    const mine = groupBy === "family" ? (ctx.member.familyId ?? "") : ctx.user._id;
    return [...board.entries()]
      .map(([key, points]) => ({ key, name: nameOf(key), color: colorOf(key), points, isMine: key === mine }))
      .filter((entry) => entry.name)
      .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
      .slice(0, config.limit ?? 20);
  },
});
