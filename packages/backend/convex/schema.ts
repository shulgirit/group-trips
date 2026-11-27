import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  bookingItem,
  chatCandidate,
  destination,
  familyMember,
  groupKind,
  homeBase,
  inviteRole,
  participants,
  placeCategory,
  pollOption,
  stop,
  tripAi,
  tripRole,
  tripStatus,
} from "./lib/validators";

/**
 * App data. Identity (users, accounts, sessions) lives in the Better Auth
 * component (convex/betterAuth); `users` here is the app profile, linked by
 * `authId`. Every table migrated from Firestore keeps `firebaseId` so the
 * import is idempotent and old links (/t/<firebaseTripId>) still resolve.
 */
export default defineSchema({
  users: defineTable({
    /** Better Auth user id */
    authId: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    image: v.optional(v.string()),
    /** Anonymous Better Auth user (guest / kid device) */
    guest: v.boolean(),
    locale: v.optional(v.string()),
    firebaseUid: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    /** Presence (presence.heartbeat, throttled): last time the app was opened / foregrounded */
    lastSeenAt: v.optional(v.number()),
    platform: v.optional(v.union(v.literal("ios"), v.literal("android"), v.literal("web"))),
    appVersion: v.optional(v.string()),
    /** ISO 3166 alpha-2 of the device region setting (not geolocation) */
    country: v.optional(v.string()),
    /** Trip Layouts renderer in the app's JS bundle (LAYOUT_RENDERER_VERSION); absent = an app without layouts */
    layoutRenderer: v.optional(v.number()),
  })
    .index("by_authId", ["authId"])
    .index("by_firebaseUid", ["firebaseUid"])
    .index("by_lastSeen", ["lastSeenAt"]),

  /** One row per user per active day (UTC) — DAU and retention for the admin panel */
  userDays: defineTable({
    userId: v.id("users"),
    /** YYYY-MM-DD (UTC) */
    day: v.string(),
    platform: v.optional(v.union(v.literal("ios"), v.literal("android"), v.literal("web"))),
  })
    .index("by_user_day", ["userId", "day"])
    .index("by_day", ["day"]),

  trips: defineTable({
    name: v.string(),
    emoji: v.string(),
    destination,
    stops: v.array(stop),
    startDate: v.string(),
    endDate: v.string(),
    timezone: v.string(),
    currency: v.string(),
    /** Currencies offered for expenses; absent = the stops' + ILS */
    currencies: v.optional(v.array(v.string())),
    /** AI-planned trip not yet confirmed by its organizer: private, no reminders or pushes, dates may move */
    tentative: v.optional(v.boolean()),
    /** True while the dates are a suggestion (shifted wholesale by confirmDates) */
    datesApproximate: v.optional(v.boolean()),
    plannedFrom: v.optional(v.literal("ai")),
    /** What the person asked the planner for */
    planPrompt: v.optional(v.string()),
    /** The planner's date reasoning and practical tips, shown on the tentative banner */
    planNotes: v.optional(v.string()),
    /** Wizard progress of a draft: the furthest step reached (0-4); cleared when the trip goes live */
    draftStep: v.optional(v.number()),
    /** The currency the combined settle-up is shown in; absent = ILS when offered, else the first currency */
    mainCurrency: v.optional(v.string()),
    /** Manually edited rates: units of the main currency per 1 unit of the key (absent key = live market rate) */
    rateOverrides: v.optional(v.record(v.string(), v.number())),
    coverImage: v.union(v.string(), v.null()),
    coverTriedAt: v.optional(v.number()),
    departureAt: v.optional(v.union(v.string(), v.null())),
    departureNote: v.optional(v.string()),
    homeBase: v.union(homeBase, v.null()),
    groupKind,
    groupName: v.string(),
    ai: tripAi,
    aboutUs: v.optional(v.string()),
    summary: v.optional(v.string()),
    membersCanDeletePlaces: v.boolean(),
    status: tripStatus,
    ownerId: v.id("users"),
    plan: v.literal("free"),
    /** Migrated Sicily/Sardinia trips: their static hero/persona config key */
    legacyKey: v.optional(v.string()),
    firebaseId: v.optional(v.string()),
    /** Trip Layouts: this trip's own published layout (kind "trip"); absent = the default app */
    layoutId: v.optional(v.id("layouts")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_firebaseId", ["firebaseId"])
    .index("by_status", ["status"]),

  /** Replaces members/{uid}, trips/*\/users/{uid}, users.tripIds and the `t` claim */
  memberships: defineTable({
    tripId: v.id("trips"),
    userId: v.id("users"),
    role: tripRole,
    displayName: v.string(),
    image: v.optional(v.string()),
    familyId: v.union(v.id("families"), v.null()),
    memberKey: v.union(v.string(), v.null()),
    guest: v.boolean(),
    joinedAt: v.number(),
    lastOpenedAt: v.optional(v.number()),
  })
    .index("by_trip", ["tripId"])
    .index("by_user", ["userId"])
    .index("by_trip_user", ["tripId", "userId"]),

  families: defineTable({
    tripId: v.id("trips"),
    /** Client-chosen stable id (creator wizard); migrated = Firestore doc id */
    key: v.string(),
    name: v.string(),
    color: v.string(),
    order: v.number(),
    members: v.array(familyMember),
  })
    .index("by_trip", ["tripId", "order"])
    .index("by_trip_key", ["tripId", "key"]),

  invites: defineTable({
    /** Public code in /j/<code>; migrated codes are kept so old links work */
    code: v.string(),
    tripId: v.id("trips"),
    role: inviteRole,
    familyId: v.union(v.id("families"), v.null()),
    createdBy: v.id("users"),
    expiresAt: v.number(),
    maxUses: v.number(),
    uses: v.number(),
    revoked: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_code", ["code"])
    .index("by_trip", ["tripId"]),

  places: defineTable({
    tripId: v.id("trips"),
    source: v.optional(v.union(v.literal("ai_plan"), v.literal("booking"), v.literal("manual"))),
    name: v.string(),
    category: placeCategory,
    area: v.optional(v.string()),
    address: v.optional(v.string()),
    lat: v.optional(v.union(v.number(), v.null())),
    lng: v.optional(v.union(v.number(), v.null())),
    website: v.optional(v.string()),
    bookingUrl: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
    photoTriedAt: v.optional(v.number()),
    summary: v.optional(v.string()),
    openingHours: v.optional(v.string()),
    priceNotes: v.optional(v.string()),
    recommendedDurationMin: v.optional(v.union(v.number(), v.null())),
    tips: v.optional(v.string()),
    reviewsSummary: v.optional(v.string()),
    popularDishes: v.optional(v.string()),
    favorite: v.optional(v.boolean()),
    stayFrom: v.optional(v.string()),
    stayTo: v.optional(v.string()),
    sourceUrl: v.optional(v.string()),
    createdBy: v.optional(v.id("users")),
    createdByName: v.optional(v.string()),
    firebaseId: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_trip", ["tripId"])
    .index("by_creator", ["createdBy"])
    .index("by_firebaseId", ["tripId", "firebaseId"]),

  events: defineTable({
    tripId: v.id("trips"),
    title: v.string(),
    emoji: v.optional(v.string()),
    placeId: v.union(v.id("places"), v.null()),
    /** YYYY-MM-DD in the trip's time zone */
    day: v.string(),
    /** HH:mm */
    startTime: v.string(),
    durationMin: v.union(v.number(), v.null()),
    participants,
    notes: v.optional(v.string()),
    /** Scheduled reminder push (cancelled/rescheduled when the event moves) */
    reminderJobId: v.optional(v.id("_scheduled_functions")),
    reminderSentAt: v.optional(v.number()),
    /** Where it came from: AI plan items can be replaced by real bookings */
    source: v.optional(v.union(v.literal("ai_plan"), v.literal("booking"), v.literal("manual"))),
    createdBy: v.optional(v.id("users")),
    createdByName: v.optional(v.string()),
    firebaseId: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_trip_day", ["tripId", "day", "startTime"])
    .index("by_place", ["placeId"])
    .index("by_creator", ["createdBy"])
    .index("by_firebaseId", ["tripId", "firebaseId"]),

  expenses: defineTable({
    tripId: v.id("trips"),
    payerFamilyId: v.id("families"),
    description: v.string(),
    amount: v.number(),
    currency: v.string(),
    date: v.string(),
    /** null = every family */
    participantFamilyIds: v.union(v.array(v.id("families")), v.null()),
    /** familyId → people who took part */
    participantCounts: v.optional(v.record(v.string(), v.number())),
    kind: v.optional(v.literal("settlement")),
    settledByName: v.optional(v.string()),
    createdBy: v.optional(v.id("users")),
    firebaseId: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_trip", ["tripId", "date"])
    .index("by_firebaseId", ["tripId", "firebaseId"]),

  polls: defineTable({
    tripId: v.id("trips"),
    question: v.string(),
    options: v.array(pollOption),
    closed: v.boolean(),
    pinned: v.boolean(),
    createdBy: v.optional(v.id("users")),
    firebaseId: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_trip", ["tripId"])
    .index("by_firebaseId", ["tripId", "firebaseId"]),

  pollVotes: defineTable({
    pollId: v.id("polls"),
    tripId: v.id("trips"),
    userId: v.id("users"),
    optionId: v.string(),
    /** Denormalized for the "who voted" list */
    name: v.string(),
  })
    .index("by_poll", ["pollId"])
    .index("by_poll_user", ["pollId", "userId"])
    .index("by_trip_user", ["tripId", "userId"]),

  documents: defineTable({
    tripId: v.id("trips"),
    ownerId: v.id("users"),
    ownerName: v.string(),
    visibility: v.union(v.literal("shared"), v.literal("private")),
    name: v.string(),
    storageId: v.id("_storage"),
    contentType: v.string(),
    size: v.number(),
    firebaseId: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_trip_visibility", ["tripId", "visibility"])
    .index("by_trip_owner", ["tripId", "ownerId"]),

  chatSessions: defineTable({
    tripId: v.id("trips"),
    ownerId: v.id("users"),
    title: v.string(),
    firebaseId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_trip_owner", ["tripId", "ownerId", "updatedAt"])
    .index("by_trip", ["tripId"]),

  chatMessages: defineTable({
    sessionId: v.id("chatSessions"),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    /** pending → the AI action is still writing this message */
    status: v.union(v.literal("pending"), v.literal("done"), v.literal("error")),
    imageStorageId: v.optional(v.id("_storage")),
    candidates: v.optional(v.array(chatCandidate)),
    createdAt: v.number(),
  }).index("by_session", ["sessionId", "createdAt"]),

  locations: defineTable({
    tripId: v.id("trips"),
    userId: v.id("users"),
    name: v.string(),
    familyId: v.union(v.id("families"), v.null()),
    lat: v.number(),
    lng: v.number(),
    accuracy: v.optional(v.number()),
    updatedAt: v.number(),
    expiresAt: v.number(),
  })
    .index("by_trip_user", ["tripId", "userId"])
    .index("by_expires", ["expiresAt"]),

  imports: defineTable({
    tripId: v.id("trips"),
    createdBy: v.id("users"),
    fileName: v.string(),
    storageId: v.union(v.id("_storage"), v.null()),
    contentType: v.string(),
    size: v.number(),
    status: v.union(v.literal("processing"), v.literal("review"), v.literal("applied"), v.literal("failed")),
    items: v.array(bookingItem),
    error: v.optional(v.string()),
    createdAt: v.number(),
    appliedAt: v.optional(v.number()),
  })
    .index("by_trip", ["tripId"])
    .index("by_trip_creator", ["tripId", "createdBy"]),

  /**
   * Trip Layouts (packages/shared/src/layout): a trip's own layout or a reusable template. Edits go to `draft`;
   * publishing appends an immutable layoutVersions row and points `currentVersion` at it (rollback re-points).
   */
  layouts: defineTable({
    /** "default" is reserved for a future global override of the built-in app */
    kind: v.union(v.literal("default"), v.literal("template"), v.literal("trip")),
    name: v.string(),
    description: v.optional(v.string()),
    tripId: v.optional(v.id("trips")),
    /** The published version members see; absent = never published */
    currentVersion: v.optional(v.number()),
    /** Highest version number issued (numbers are never reused) */
    latestVersion: v.number(),
    /** Work in progress (always a valid spec); absent = same as the current version */
    draft: v.optional(v.any()),
    draftUpdatedAt: v.optional(v.number()),
    /** The template this layout was last started from (display only) */
    fromTemplate: v.optional(v.string()),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_kind", ["kind", "updatedAt"])
    .index("by_trip", ["tripId"]),

  /** Immutable published versions of a layout */
  layoutVersions: defineTable({
    layoutId: v.id("layouts"),
    version: v.number(),
    spec: v.any(),
    note: v.string(),
    minClientVersion: v.number(),
    createdBy: v.id("users"),
    createdAt: v.number(),
  }).index("by_layout", ["layoutId", "version"]),

  /**
   * Progress people save in layout blocks (checklist ticks, progress-map sections, quiz answers, bingo cells).
   * ownerKey: "trip" (scope trip), a families id (scope family) or a users id (scope user); key = the item /
   * region / question / cell id from the block config.
   */
  tripBlockData: defineTable({
    tripId: v.id("trips"),
    blockId: v.string(),
    scope: v.union(v.literal("trip"), v.literal("family"), v.literal("user")),
    ownerKey: v.string(),
    key: v.string(),
    value: v.any(),
    photoStorageId: v.optional(v.id("_storage")),
    updatedBy: v.id("users"),
    updatedAt: v.number(),
  })
    .index("by_trip_block", ["tripId", "blockId", "ownerKey", "key"])
    .index("by_trip", ["tripId"]),

  /** Platform owners (the admin panel). Granted only with the CLI: `npx convex run admin:grantAdmin '{"email":"…"}'` */
  platformAdmins: defineTable({
    userId: v.id("users"),
    createdAt: v.number(),
  }).index("by_user", ["userId"]),

  /** Append-only record of everything an admin changed */
  adminAudit: defineTable({
    adminId: v.id("users"),
    action: v.string(),
    target: v.string(),
    detail: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_created", ["createdAt"]),

  /** Remote content & flags the apps read at runtime (banners, feature flags, defaults) — no app update needed */
  appConfig: defineTable({
    key: v.string(),
    value: v.any(),
    updatedBy: v.id("users"),
    updatedAt: v.number(),
  }).index("by_key", ["key"]),

  /** One row per AI reply: latency and cost for the admin dashboard (no message text) */
  aiRuns: defineTable({
    tripId: v.id("trips"),
    ok: v.boolean(),
    totalMs: v.number(),
    llmMs: v.number(),
    toolMs: v.number(),
    decorateMs: v.number(),
    rounds: v.number(),
    firstEffort: v.string(),
    tools: v.array(v.string()),
    promptTokens: v.number(),
    completionTokens: v.number(),
    model: v.string(),
    createdAt: v.number(),
  })
    .index("by_trip", ["tripId"])
    .index("by_created", ["createdAt"]),

  /** One AI trip-planner request from free text; the client watches `status` and `phase` */
  planRuns: defineTable({
    userId: v.id("users"),
    text: v.string(),
    locale: v.string(),
    status: v.union(v.literal("running"), v.literal("done"), v.literal("failed")),
    phase: v.string(),
    detail: v.optional(v.string()),
    tripId: v.optional(v.id("trips")),
    error: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_user", ["userId", "createdAt"]),

  /** Monthly AI quota per trip */
  usage: defineTable({
    tripId: v.id("trips"),
    month: v.string(),
    aiCalls: v.number(),
    bookingImports: v.number(),
  }).index("by_trip_month", ["tripId", "month"]),

  /** Web-push subscriptions for the web app during the transition */
  webPushSubscriptions: defineTable({
    tripId: v.id("trips"),
    userId: v.id("users"),
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
    locale: v.string(),
    createdAt: v.number(),
  })
    .index("by_trip", ["tripId"])
    .index("by_trip_user", ["tripId", "userId"])
    .index("by_endpoint", ["endpoint"]),

  /** Expo push tokens of the native app — per device, following its signed-in user */
  appPushTokens: defineTable({
    userId: v.id("users"),
    token: v.string(),
    platform: v.union(v.literal("ios"), v.literal("android")),
    locale: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_token", ["token"]),

  /** Content / member reports from inside the app (App Store 1.2); reviewed by the owner */
  reports: defineTable({
    tripId: v.id("trips"),
    reporterId: v.id("users"),
    kind: v.union(v.literal("ai_reply"), v.literal("place"), v.literal("member"), v.literal("other")),
    /** The reported thing's id (message, place or membership) */
    targetId: v.string(),
    /** A short copy of what was reported, so it can be judged even if deleted later */
    excerpt: v.string(),
    reason: v.string(),
    status: v.union(v.literal("open"), v.literal("reviewed")),
    createdAt: v.number(),
  })
    .index("by_trip", ["tripId", "createdAt"])
    .index("by_status", ["status", "createdAt"]),

  /** Exchange-rate cache (EUR base), refreshed by a cron */
  rates: defineTable({
    base: v.string(),
    rates: v.record(v.string(), v.number()),
    fetchedAt: v.number(),
  }).index("by_base", ["base"]),
});
