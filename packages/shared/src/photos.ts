/**
 * Photo caps the server enforces (packages/backend/convex/lib/photos.ts) and the app explains when they're hit.
 * Gallery photos and route photos count together.
 */
export const PHOTO_LIMITS = {
  /** Photos one trip may hold */
  perTrip: 3000,
  /** Photos one person may add in 24 hours (all trips) */
  perUserPerDay: 300,
  /** Photos picked in one go */
  perPick: 30,
} as const;

/** The ConvexError detail of a refused photo (code "limit") */
export type PhotoLimitReason = "photos_daily" | "photos_trip";
