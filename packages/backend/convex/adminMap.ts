import { tripPhase } from "@together/shared/trip-doc";
import { todayIso } from "@together/shared/trip";
import { adminQuery } from "./lib/functions";

/**
 * Admin panel — the world map: one dot per trip at its destination, with what the popup needs.
 * Bounded like the rest of the dashboard (it is a map, not an export).
 */
export const tripPoints = adminQuery({
  args: {},
  handler: async (ctx) => {
    const trips = await ctx.db.query("trips").order("desc").take(3_000);
    const today = todayIso();
    const points = await Promise.all(
      trips.map(async (trip) => {
        const { lat, lng } = trip.destination;
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
        const members = await ctx.db.query("memberships").withIndex("by_trip", (q) => q.eq("tripId", trip._id)).take(200);
        const phase = trip.status === "draft" ? "draft" : trip.status === "archived" ? "archived" : tripPhase(trip, today);
        return {
          id: trip._id,
          name: trip.name,
          destination: trip.destination.label,
          country: trip.destination.country ?? null,
          lat,
          lng,
          startDate: trip.startDate,
          endDate: trip.endDate,
          status: trip.status,
          tentative: Boolean(trip.tentative),
          /** live | upcoming | past | draft | archived */
          phase,
          members: members.length,
          createdAt: trip._creationTime,
        };
      }),
    );
    return { points: points.filter((point) => point !== null), capped: trips.length === 3_000 };
  },
});
