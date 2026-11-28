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
    /**
     * An expedition with no dates (a long route walked in parts over years). startDate/endDate still hold a wide
     * placeholder range so date-based code keeps working, but the apps never show it.
     */
    openEnded: v.optional(v.boolean()),
    /** The route pack (convex/routePacks) a route expedition walks; absent = the default pack */
    routePack: v.optional(v.string()),
    /** The client (agency / group) this trip was made for (admin: Clients) */
    clientId: v.optional(v.id("clients")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_firebaseId", ["firebaseId"])
    .index("by_status", ["status"])
    .index("by_client", ["clientId"]),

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
    /** Set when the version was compiled from add-ons: the add-on state it was made from (@together/shared/addons) */
    addons: v.optional(v.any()),
    createdBy: v.id("users"),
    createdAt: v.number(),
  }).index("by_layout", ["layoutId", "version"]),

  /**
   * Add-ons (admin): a trip's work-in-progress add-on state. Publishing compiles it into a layout version (whose
   * `addons` keeps the state it was made from), so what members see is always a normal layout. `baseSetup` is the
   * client setup last applied to this trip (what "apply to all" merges against to keep the trip's own changes).
   */
  tripAddons: defineTable({
    tripId: v.id("trips"),
    draft: v.any(),
    draftUpdatedAt: v.number(),
    updatedBy: v.id("users"),
    baseSetup: v.optional(v.any()),
    baseSetupAt: v.optional(v.number()),
  }).index("by_trip", ["tripId"]),

  /** Admin: the agencies / groups the app is sold to, each with a starting setup of add-ons for its trips */
  clients: defineTable({
    name: v.string(),
    contact: v.optional(v.string()),
    notes: v.optional(v.string()),
    /** A name for the starting setup ("Families on the trail") */
    setupName: v.optional(v.string()),
    /** Add-on state every new trip of this client starts from */
    setup: v.any(),
    setupUpdatedAt: v.number(),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_name", ["name"]),

  /** Admin: add-ons clients asked for that don't exist yet (catalog "Requested") */
  addonRequests: defineTable({
    name: v.string(),
    description: v.optional(v.string()),
    clientId: v.optional(v.id("clients")),
    status: v.union(v.literal("requested"), v.literal("planned"), v.literal("declined")),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_created", ["createdAt"]),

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

  /**
   * Route expedition (convex/trail.ts; the route's content in convex/routePacks, the math in @together/shared/route).
   * Only trips whose published layout has trail blocks accept these rows. Segments are the pack's segments by number;
   * km are measured along a segment from its start, on the official length.
   */
  trailOutings: defineTable({
    tripId: v.id("trips"),
    /** "" = named after its route */
    title: v.string(),
    status: v.union(v.literal("planned"), v.literal("done")),
    parts: v.array(v.object({ segment: v.number(), fromKm: v.number(), toKm: v.number() })),
    /** YYYY-MM-DD; absent = not decided yet */
    day: v.optional(v.string()),
    startTime: v.optional(v.string()),
    /** Date poll: candidate days in the order of the poll's options */
    candidateDays: v.optional(v.array(v.string())),
    pollId: v.optional(v.id("polls")),
    familyIds: v.array(v.id("families")),
    meetingPoint: v.optional(v.string()),
    notes: v.optional(v.string()),
    cars: v.array(
      v.object({ id: v.string(), driver: v.string(), seats: v.number(), kidSeats: v.number(), fourByFour: v.boolean(), waitsAtEnd: v.boolean() })
    ),
    /** Built-in items have a `code` (translated in the app); custom ones a `label` */
    checklist: v.array(v.object({ id: v.string(), code: v.optional(v.string()), label: v.optional(v.string()), perFamily: v.boolean() })),
    ticks: v.array(v.object({ itemId: v.string(), familyId: v.union(v.id("families"), v.null()), byName: v.string() })),
    points: v.array(
      v.object({
        id: v.string(),
        kind: v.union(v.literal("viewpoint"), v.literal("spring"), v.literal("lunch"), v.literal("parking"), v.literal("other")),
        name: v.string(),
        lat: v.number(),
        lng: v.number(),
      })
    ),
    /** The schedule event of a dated outing (reminders come with it) */
    eventId: v.optional(v.id("events")),
    createdBy: v.id("users"),
    createdByName: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    doneAt: v.optional(v.number()),
    /** The kid-sized stage it was planned from (the pack's / trip's stage id, e.g. "4a") */
    stageId: v.optional(v.string()),
    /** Where to meet (the stage start's parking): navigation links */
    meetingAt: v.optional(v.object({ lat: v.number(), lng: v.number() })),
    /** How the group gets back to the cars */
    returnPlan: v.optional(v.union(v.literal("carAtEnd"), v.literal("pickup"), v.literal("outAndBack"))),
    /** Who walked it ("<familyId>:<memberKey>"), set on "we walked it"; their walks carry the same list */
    walkers: v.optional(v.array(v.string())),
  }).index("by_trip", ["tripId", "createdAt"]),

  /** Km walked: one row per part. scope "group" counts for the group and the credited families; "family" for that family only. */
  trailWalks: defineTable({
    tripId: v.id("trips"),
    segment: v.number(),
    fromKm: v.number(),
    toKm: v.number(),
    scope: v.union(v.literal("group"), v.literal("family")),
    familyIds: v.array(v.id("families")),
    outingId: v.optional(v.id("trailOutings")),
    day: v.string(),
    /** People who walked it ("<familyId>:<memberKey>"): per-person km and badges */
    people: v.optional(v.array(v.string())),
    createdBy: v.id("users"),
    byName: v.string(),
    createdAt: v.number(),
  })
    .index("by_trip", ["tripId", "segment"])
    .index("by_outing", ["outingId"]),

  trailPhotos: defineTable({
    tripId: v.id("trips"),
    storageId: v.id("_storage"),
    segment: v.number(),
    km: v.optional(v.number()),
    lat: v.optional(v.number()),
    lng: v.optional(v.number()),
    outingId: v.optional(v.id("trailOutings")),
    caption: v.optional(v.string()),
    familyId: v.union(v.id("families"), v.null()),
    uploadedBy: v.id("users"),
    byName: v.string(),
    createdAt: v.number(),
    /** A ~400 px preview the phone uploads next to the photo (grids use it); older rows have none */
    thumbStorageId: v.optional(v.id("_storage")),
    /** Bytes stored (photo + preview); older rows have none */
    size: v.optional(v.number()),
  })
    .index("by_trip", ["tripId", "createdAt"])
    .index("by_trip_segment", ["tripId", "segment", "createdAt"])
    .index("by_uploader", ["uploadedBy", "createdAt"]),

  /**
   * Gallery add-on (convex/gallery.ts): photos people add to the trip's album. Accepted only while the trip's
   * published layout has a gallery block. Route photos stay in trailPhotos and are shown in the gallery too.
   */
  tripPhotos: defineTable({
    tripId: v.id("trips"),
    storageId: v.id("_storage"),
    /** YYYY-MM-DD the photo was taken (camera date) or added (trip time zone) */
    day: v.string(),
    /** The trip place it was taken at (GPS within ~300 m of a saved place) */
    placeId: v.optional(v.id("places")),
    lat: v.optional(v.number()),
    lng: v.optional(v.number()),
    caption: v.optional(v.string()),
    familyId: v.union(v.id("families"), v.null()),
    uploadedBy: v.id("users"),
    byName: v.string(),
    createdAt: v.number(),
    /** A ~400 px preview the phone uploads next to the photo (grids use it); older rows have none */
    thumbStorageId: v.optional(v.id("_storage")),
    /** Bytes stored (photo + preview); older rows have none */
    size: v.optional(v.number()),
  })
    .index("by_trip", ["tripId", "createdAt"])
    .index("by_uploader", ["uploadedBy", "createdAt"]),

  /** Organizer / admin notes and suggested split points (km) per segment of a trip */
  trailSegmentNotes: defineTable({
    tripId: v.id("trips"),
    segment: v.number(),
    notes: v.string(),
    splits: v.array(v.number()),
    updatedBy: v.id("users"),
    updatedAt: v.number(),
  }).index("by_trip_segment", ["tripId", "segment"]),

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
