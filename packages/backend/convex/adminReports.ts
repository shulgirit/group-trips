import { v } from "convex/values";
import { fail } from "./lib/authz";
import { audit } from "./lib/admin";
import { adminMutation, adminQuery } from "./lib/functions";

/** Admin panel — the in-app reports queue (reports.submit). */

export const listReports = adminQuery({
  args: { status: v.optional(v.union(v.literal("open"), v.literal("reviewed"))), limit: v.optional(v.number()) },
  handler: async (ctx, { status, limit }) => {
    const take = Math.min(limit ?? 100, 300);
    const rows = status
      ? await ctx.db.query("reports").withIndex("by_status", (q) => q.eq("status", status)).order("desc").take(take)
      : await ctx.db.query("reports").order("desc").take(take);
    return Promise.all(
      rows.map(async (row) => {
        const [trip, reporter] = await Promise.all([ctx.db.get(row.tripId), ctx.db.get(row.reporterId)]);
        return {
          id: row._id,
          kind: row.kind,
          status: row.status,
          targetId: row.targetId,
          excerpt: row.excerpt,
          reason: row.reason,
          createdAt: row.createdAt,
          tripId: row.tripId,
          tripName: trip?.name ?? "(deleted)",
          reporterId: row.reporterId,
          reporterName: reporter?.name || reporter?.email || "(deleted)",
        };
      })
    );
  },
});

export const resolveReport = adminMutation({
  args: { reportId: v.id("reports"), status: v.union(v.literal("open"), v.literal("reviewed")), note: v.optional(v.string()) },
  handler: async (ctx, { reportId, status, note }) => {
    const row = await ctx.db.get(reportId);
    if (!row) fail("not_found");
    if (row.status === status) return;
    await ctx.db.patch(reportId, { status });
    await audit(ctx, status === "reviewed" ? "resolve_report" : "reopen_report", reportId, `${row.kind} in ${row.tripId}${note?.trim() ? `: ${note.trim()}` : ""}`);
  },
});
