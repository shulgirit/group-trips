import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Event reminders are scheduled per event (events.remind); only cleanups run here.
crons.interval("expired shared locations", { minutes: 15 }, internal.locations.deleteExpired);
crons.daily("exchange rates", { hourUTC: 4, minuteUTC: 17 }, internal.rates.refresh);
// Google Places photo links expire after a few weeks; re-fetch the ones that stopped loading
crons.daily("refresh expired photos", { hourUTC: 3, minuteUTC: 41 }, internal.photos.refreshExpired);

export default crons;
