import { afterEach, describe, expect, it, vi } from "vitest";
import { api, components, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import betterAuthSchema from "../convex/betterAuth/schema";
import { dayRetention, weeklyCohorts, weekStart } from "../convex/lib/retention";
import { makeTest, type T, tripInput, userClient } from "./setup";

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (error: { data?: { code?: string; detail?: string } }) => error.data?.detail ?? error.data?.code ?? String(error)
  );

const betterAuthModules = import.meta.glob(["../convex/betterAuth/**/*.ts", "!../convex/betterAuth/auth.ts", "!../convex/betterAuth/**/*.d.ts"]);

async function setup() {
  const t = makeTest();
  t.registerComponent("betterAuth", betterAuthSchema, betterAuthModules);
  const admin = await userClient(t, { name: "Owner" });
  await t.run((ctx) => ctx.db.patch(admin.userId, { email: "owner@example.com" }));
  await t.mutation(internal.admin.grantAdmin, { email: "owner@example.com" });
  const member = await userClient(t, { name: "Dana" });
  const guest = await userClient(t, { name: "Kid", guest: true });
  const tripId = await member.as.mutation(api.trips.create, { input: tripInput() });
  const invite = await t.run(async (ctx) => (await ctx.db.query("invites").withIndex("by_trip", (q) => q.eq("tripId", tripId)).first())!.code);
  const friend = await userClient(t, { name: "Yossi" });
  await friend.as.mutation(api.invites.redeem, { code: invite });
  const seatOf = (userId: Id<"users">) =>
    t.run(async (ctx) => (await ctx.db.query("memberships").withIndex("by_trip_user", (q) => q.eq("tripId", tripId).eq("userId", userId)).unique())!);
  return { t, admin, member, guest, friend, tripId, seatOf };
}

const auditActions = (t: T) => t.run(async (ctx) => (await ctx.db.query("adminAudit").collect()).map((row) => row.action));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("new admin functions are for platform owners only", () => {
  it("rejects signed-out users, guests and ordinary accounts on every function family", async () => {
    const { t, member, guest, tripId, seatOf, friend } = await setup();
    const seat = await seatOf(friend.userId);
    const eventId = await member.as.mutation(api.events.add, {
      tripId,
      input: { title: "Dinner", day: "2099-08-16", startTime: "20:00", participants: { type: "all" } },
    });
    const place = await member.as.mutation(api.places.add, { tripId, input: { name: "Beach", category: "beach", imageUrl: "https://example.com/b.jpg" } });
    const pollId = await member.as.mutation(api.polls.create, { tripId, question: "Q?", options: [{ label: "A" }] });
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["x"])));
    const documentId = await member.as.mutation(api.documents.create, { tripId, storageId, name: "a.txt", visibility: "shared" });
    const reportId = await t.run((ctx) =>
      ctx.db.insert("reports", { tripId, reporterId: member.userId, kind: "other", targetId: "x", excerpt: "x", reason: "", status: "open", createdAt: Date.now() })
    );
    const expenseId = await t.run(async (ctx) => {
      const family = (await ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", tripId)).first())!;
      return ctx.db.insert("expenses", { tripId, payerFamilyId: family._id, description: "Gas", amount: 50, currency: "EUR", date: "2099-08-16", participantFamilyIds: null, createdAt: Date.now() });
    });
    const familyIds = await t.run(async (ctx) => (await ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", tripId)).collect()).map((family) => family._id));
    const inviteId = await t.run(async (ctx) => (await ctx.db.query("invites").withIndex("by_trip", (q) => q.eq("tripId", tripId)).first())!._id);
    const snapshot = () =>
      t.run(async (ctx) => ({
        families: await ctx.db.query("families").collect(),
        seats: await ctx.db.query("memberships").collect(),
        invites: await ctx.db.query("invites").collect(),
        events: (await ctx.db.query("events").collect()).length,
        places: (await ctx.db.query("places").collect()).length,
        expenses: (await ctx.db.query("expenses").collect()).length,
        polls: (await ctx.db.query("polls").collect()).length,
      }));
    const before = await snapshot();

    type Call = (c: T) => Promise<unknown>;
    const calls: [string, Call][] = [
      ["userDetail", (c) => c.query(api.adminUsers.userDetail, { userId: member.userId })],
      ["updateUser", (c) => c.mutation(api.adminUsers.updateUser, { userId: member.userId, name: "X" })],
      ["deleteUser", (c) => c.mutation(api.adminUsers.deleteUser, { userId: friend.userId, confirm: "x" })],
      ["tripDetail", (c) => c.query(api.adminTrips.tripDetail, { tripId })],
      ["tripEvents", (c) => c.query(api.adminTrips.tripEvents, { tripId })],
      ["tripPlaces", (c) => c.query(api.adminTrips.tripPlaces, { tripId })],
      ["tripExpenses", (c) => c.query(api.adminTrips.tripExpenses, { tripId })],
      ["tripPolls", (c) => c.query(api.adminTrips.tripPolls, { tripId })],
      ["tripDocuments", (c) => c.query(api.adminTrips.tripDocuments, { tripId })],
      ["tripAi", (c) => c.query(api.adminTrips.tripAi, { tripId })],
      ["openDocument", (c) => c.mutation(api.adminTrips.openDocument, { documentId })],
      ["viewAs", (c) => c.query(api.adminTrips.viewAs, { tripId, membershipId: seat._id })],
      ["updateTrip", (c) => c.mutation(api.adminTrips.updateTrip, { tripId, name: "Hacked" })],
      ["transferOwner", (c) => c.mutation(api.adminTrips.transferOwner, { tripId, membershipId: seat._id })],
      ["updateMembership", (c) => c.mutation(api.adminTrips.updateMembership, { membershipId: seat._id, role: "admin" })],
      ["removeMember", (c) => c.mutation(api.adminTrips.removeMember, { membershipId: seat._id })],
      ["updateEvent", (c) => c.mutation(api.adminTrips.updateEvent, { eventId, title: "X" })],
      ["deleteEvent", (c) => c.mutation(api.adminTrips.deleteEvent, { eventId })],
      ["updatePlace", (c) => c.mutation(api.adminTrips.updatePlace, { placeId: place.id, name: "X" })],
      ["deletePlace", (c) => c.mutation(api.adminTrips.deletePlace, { placeId: place.id })],
      ["updateExpense", (c) => c.mutation(api.adminTrips.updateExpense, { expenseId, amount: 1 })],
      ["deleteExpense", (c) => c.mutation(api.adminTrips.deleteExpense, { expenseId })],
      ["updatePoll", (c) => c.mutation(api.adminTrips.updatePoll, { pollId, closed: true })],
      ["deletePoll", (c) => c.mutation(api.adminTrips.deletePoll, { pollId })],
      ["updateDocument", (c) => c.mutation(api.adminTrips.updateDocument, { documentId, name: "X" })],
      ["deleteDocument", (c) => c.mutation(api.adminTrips.deleteDocument, { documentId })],
      ["createFamily", (c) => c.mutation(api.adminEdit.createFamily, { tripId, name: "X" })],
      ["updateFamily", (c) => c.mutation(api.adminEdit.updateFamily, { familyId: familyIds[0], name: "X" })],
      ["reorderFamilies", (c) => c.mutation(api.adminEdit.reorderFamilies, { tripId, familyIds: [...familyIds].reverse() })],
      ["deleteFamily", (c) => c.mutation(api.adminEdit.deleteFamily, { familyId: familyIds[1], moveTo: familyIds[0] })],
      ["addFamilyMember", (c) => c.mutation(api.adminEdit.addFamilyMember, { familyId: familyIds[0], name: "X" })],
      ["updateFamilyMember", (c) => c.mutation(api.adminEdit.updateFamilyMember, { familyId: familyIds[0], key: "m-omer", name: "X" })],
      ["removeFamilyMember", (c) => c.mutation(api.adminEdit.removeFamilyMember, { familyId: familyIds[0], key: "m-omer" })],
      ["moveFamilyMember", (c) => c.mutation(api.adminEdit.moveFamilyMember, { familyId: familyIds[0], key: "m-omer", toFamilyId: familyIds[1] })],
      ["updateMember", (c) => c.mutation(api.adminEdit.updateMember, { membershipId: seat._id, displayName: "X" })],
      ["createTripInvite", (c) => c.mutation(api.adminEdit.createTripInvite, { tripId, role: "admin", familyId: null, days: 5 })],
      ["updateInvite", (c) => c.mutation(api.adminEdit.updateInvite, { inviteId, revoked: true })],
      ["createEvent", (c) => c.mutation(api.adminEdit.createEvent, { tripId, input: { title: "X", day: "2099-08-16", startTime: "10:00", participants: { type: "all" } } })],
      ["createPlace", (c) => c.mutation(api.adminEdit.createPlace, { tripId, input: { name: "X", category: "other", imageUrl: "https://example.com/x.jpg" } })],
      ["createExpense", (c) => c.mutation(api.adminEdit.createExpense, { tripId, payerFamilyId: familyIds[0], description: "X", amount: 1, currency: "EUR", date: "2099-08-16", participantFamilyIds: null })],
      ["createPoll", (c) => c.mutation(api.adminEdit.createPoll, { tripId, question: "X", options: [{ label: "A" }] })],
      ["locatePlace", (c) => c.action(api.adminEdit.locatePlace, { placeId: place.id })],
      ["pushRecipients", (c) => c.query(api.adminPush.pushRecipients, { target: { kind: "everyone" } })],
      ["sendPush", (c) => c.mutation(api.adminPush.sendPush, { target: { kind: "everyone" }, title: "Hi", body: "" })],
      ["dashboard", (c) => c.query(api.adminAnalytics.dashboard, {})],
      ["growth", (c) => c.query(api.adminAnalytics.growth, {})],
      ["retention", (c) => c.query(api.adminAnalytics.retention, {})],
      ["tripActivity", (c) => c.query(api.adminAnalytics.tripActivity, {})],
      ["costs", (c) => c.query(api.adminAnalytics.costs, {})],
      ["listReports", (c) => c.query(api.adminReports.listReports, {})],
      ["resolveReport", (c) => c.mutation(api.adminReports.resolveReport, { reportId, status: "reviewed" })],
    ];
    for (const [name, call] of calls) {
      expect(await code(call(t)), `${name} signed out`).toBe("unauthenticated");
      expect(await code(call(guest.as as unknown as T)), `${name} guest`).toBe("sign_in_required");
      expect(await code(call(member.as as unknown as T)), `${name} member`).toBe("forbidden");
    }
    // Nothing changed and nothing was audited
    expect(await auditActions(t)).toEqual(["grant_admin"]);
    expect((await t.run((ctx) => ctx.db.get(tripId)))?.name).toBe("Sicily summer");
    expect(await t.run((ctx) => ctx.db.get(eventId))).not.toBeNull();
    expect(await snapshot()).toEqual(before);
  });
});

describe("full trip editing", () => {
  const familiesOf = (t: T, tripId: Id<"trips">) => t.run((ctx) => ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", tripId)).collect());

  it("every trip setting: emoji, stops, money, group, home base, AI persona, permissions, tentative", async () => {
    vi.useFakeTimers();
    const { t, admin, tripId } = await setup();
    const trip0 = (await t.run((ctx) => ctx.db.get(tripId)))!;
    const stop2 = { ...trip0.stops[0], id: "s2", label: "Rome", region: "Lazio", startDate: "2099-08-24", endDate: "2099-08-28", coverImage: null };
    await admin.as.mutation(api.adminTrips.updateTrip, {
      tripId,
      emoji: "plane",
      stops: [{ ...trip0.stops[0], label: "Palermo" }, stop2],
      currencies: ["eur", "ils", "EUR"],
      mainCurrency: "ILS",
      rateOverrides: [{ code: "eur", rate: 4 }],
      homeBase: { name: "Villa", address: "Via Roma 1", lat: 38, lng: 13 },
      departureAt: "2099-08-15T06:30:00",
      departureNote: "Gate B",
      groupKind: "friends",
      groupName: "The gang",
      aboutUs: "We love beaches",
      ai: { name: "Navi", preset: "pilot", rules: ["kids", "short"], customRules: "Be brief", avatarBot: "nova" },
      membersCanDeletePlaces: false,
      coverImage: "https://example.com/new.jpg",
    });
    const trip = (await t.run((ctx) => ctx.db.get(tripId)))!;
    expect(trip).toMatchObject({
      emoji: "plane",
      destination: { label: "Palermo" },
      startDate: "2099-08-15",
      endDate: "2099-08-28",
      currencies: ["EUR", "ILS"],
      mainCurrency: "ILS",
      rateOverrides: { EUR: 4 },
      homeBase: { name: "Villa" },
      departureAt: "2099-08-15T06:30:00",
      departureNote: "Gate B",
      groupKind: "friends",
      groupName: "The gang",
      aboutUs: "We love beaches",
      ai: { name: "Navi", preset: "pilot", rules: ["kids", "short"], customRules: "Be brief", avatar: { kind: "bot", id: "nova" } },
      membersCanDeletePlaces: false,
      coverImage: "https://example.com/new.jpg",
    });
    expect(trip.stops.map((s) => s.label)).toEqual(["Palermo", "Rome"]);
    expect(trip.stops[0].coverImage).toBe("https://example.com/new.jpg");

    // Same rules as the creator
    expect(await code(admin.as.mutation(api.adminTrips.updateTrip, { tripId, stops: [stop2, trip0.stops[0]] }))).toBe("stops_out_of_order");
    expect(await code(admin.as.mutation(api.adminTrips.updateTrip, { tripId, ai: { name: "x".repeat(31) } }))).toMatch(/^ai name/);
    expect(await code(admin.as.mutation(api.adminTrips.updateTrip, { tripId, ai: { avatarBot: "nope" } }))).toBe("avatar");
    expect(await code(admin.as.mutation(api.adminTrips.updateTrip, { tripId, currencies: ["EURO"] }))).toBe("currencies");
    // A new main currency drops the hand-edited rates (trips.setMainCurrency)
    await admin.as.mutation(api.adminTrips.updateTrip, { tripId, mainCurrency: "EUR" });
    expect((await t.run((ctx) => ctx.db.get(tripId)))?.rateOverrides).toEqual({});

    // Tentative: reminders stop; publishing brings them back
    const eventId = await admin.as.mutation(api.adminEdit.createEvent, { tripId, input: { title: "Boat", day: "2099-08-16", startTime: "10:00", participants: { type: "all" } } });
    expect((await t.run((ctx) => ctx.db.get(eventId)))?.reminderJobId).toBeDefined();
    await admin.as.mutation(api.adminTrips.updateTrip, { tripId, tentative: true });
    expect((await t.run((ctx) => ctx.db.get(eventId)))?.reminderJobId).toBeUndefined();
    await admin.as.mutation(api.adminTrips.updateTrip, { tripId, tentative: false });
    expect((await t.run((ctx) => ctx.db.get(eventId)))?.reminderJobId).toBeDefined();

    const log = await admin.as.query(api.admin.auditLog, {});
    expect(log.filter((row) => row.action === "update_trip").length).toBe(4);
    expect(log.find((row) => row.action === "update_trip" && row.detail?.includes("emoji"))?.detail).toMatch(/stops: Palermo/);
  });

  it("families: rename and recolor keep seats; reorder; delete only when empty or with everything moved", async () => {
    const { t, admin, member, friend, tripId, seatOf } = await setup();
    const [tal, levi] = await familiesOf(t, tripId);
    const before = await seatOf(member.userId);
    expect(before).toMatchObject({ familyId: tal._id, memberKey: "m-omer" });

    await admin.as.mutation(api.adminEdit.updateFamily, { familyId: tal._id, name: "The Tals", color: "olive" });
    expect(await t.run((ctx) => ctx.db.get(tal._id))).toMatchObject({ name: "The Tals", color: "olive", members: tal.members });
    expect(await seatOf(member.userId)).toMatchObject({ familyId: tal._id, memberKey: "m-omer", displayName: before.displayName });
    const detail = (await admin.as.query(api.adminTrips.tripDetail, { tripId }))!;
    expect(detail.families.find((f) => f.id === tal._id)?.members.find((m) => m.key === "m-omer")?.linkedMembershipId).toBe(before._id);

    await admin.as.mutation(api.adminEdit.reorderFamilies, { tripId, familyIds: [levi._id, tal._id] });
    expect((await familiesOf(t, tripId)).map((f) => f.name)).toEqual(["Levi family", "The Tals"]);

    // New, empty family: deletable as is
    const extra = await admin.as.mutation(api.adminEdit.createFamily, { tripId, name: "Cohen", members: [{ name: "Avi" }, { name: "Gal", kid: true, age: 7 }] });
    const cohen = (await t.run((ctx) => ctx.db.get(extra)))!;
    expect(cohen.members.map((m) => [m.name, Boolean(m.kid), m.age ?? null])).toEqual([["Avi", false, null], ["Gal", true, 7]]);
    expect(new Set([...tal.members, ...levi.members, ...cohen.members].map((m) => m.key)).size).toBe(5);

    // Levi has people and expenses: it must be merged into another family
    await admin.as.mutation(api.adminEdit.updateMember, { membershipId: (await seatOf(friend.userId))._id, familyId: levi._id, memberKey: "m-yossi" });
    const expenseId = await admin.as.mutation(api.adminEdit.createExpense, {
      tripId,
      payerFamilyId: levi._id,
      description: "Dinner",
      amount: 90,
      currency: "eur",
      date: "2099-08-16",
      participantFamilyIds: [levi._id, tal._id],
      participantCounts: { [levi._id]: 1, [tal._id]: 2 },
    });
    const eventId = await admin.as.mutation(api.adminEdit.createEvent, {
      tripId,
      input: { title: "Levis only", day: "2099-08-17", startTime: "09:00", participants: { type: "families", familyIds: [levi._id] } },
    });
    expect(await code(admin.as.mutation(api.adminEdit.deleteFamily, { familyId: levi._id }))).toBe("family_not_empty");
    await admin.as.mutation(api.adminEdit.deleteFamily, { familyId: levi._id, moveTo: tal._id });
    const after = await t.run(async (ctx) => ({ levi: await ctx.db.get(levi._id), tal: await ctx.db.get(tal._id), expense: await ctx.db.get(expenseId), event: await ctx.db.get(eventId) }));
    expect(after.levi).toBeNull();
    expect(after.tal?.members.map((m) => m.name)).toEqual(["Omer", "Noa", "Yossi"]);
    expect(await seatOf(friend.userId)).toMatchObject({ familyId: tal._id, memberKey: "m-yossi" });
    expect(after.expense).toMatchObject({ payerFamilyId: tal._id, participantFamilyIds: [tal._id], participantCounts: { [tal._id]: 3 } });
    expect(after.event?.participants).toEqual({ type: "families", familyIds: [tal._id] });
    const invites = await t.run((ctx) => ctx.db.query("invites").withIndex("by_trip", (q) => q.eq("tripId", tripId)).collect());
    expect(invites.some((invite) => invite.familyId === levi._id)).toBe(false);

    // An empty family goes without moving anything
    await admin.as.mutation(api.adminEdit.removeFamilyMember, { familyId: extra, key: cohen.members[0].key });
    await admin.as.mutation(api.adminEdit.removeFamilyMember, { familyId: extra, key: cohen.members[1].key });
    await admin.as.mutation(api.adminEdit.deleteFamily, { familyId: extra });
    expect((await familiesOf(t, tripId)).map((f) => f.name)).toEqual(["The Tals"]);
    expect(await auditActions(t)).toEqual([
      "grant_admin",
      "update_family",
      "reorder_families",
      "create_family",
      "update_member",
      "create_expense",
      "create_event",
      "delete_family",
      "remove_family_member",
      "remove_family_member",
      "delete_family",
    ]);
  });

  it("people: renaming a roster person renames their app seat (and votes), and the other way round", async () => {
    const { t, admin, member, friend, tripId, seatOf } = await setup();
    const [tal, levi] = await familiesOf(t, tripId);
    const pollId = await member.as.mutation(api.polls.create, { tripId, question: "Where?", options: [{ label: "Beach" }] });
    const [poll] = await member.as.query(api.polls.list, { tripId });
    await member.as.mutation(api.polls.vote, { tripId, pollId, optionId: poll.options[0].id });

    // The owner's example: edit a family member's name
    await admin.as.mutation(api.adminEdit.updateFamilyMember, { familyId: tal._id, key: "m-omer", name: "Omer T." });
    expect((await t.run((ctx) => ctx.db.get(tal._id)))?.members[0].name).toBe("Omer T.");
    expect((await seatOf(member.userId)).displayName).toBe("Omer T.");
    expect((await t.run((ctx) => ctx.db.query("pollVotes").collect()))[0].name).toBe("Omer T.");

    // Kid flag and age
    await admin.as.mutation(api.adminEdit.updateFamilyMember, { familyId: tal._id, key: "m-noa", kid: false, age: null });
    expect((await t.run((ctx) => ctx.db.get(tal._id)))?.members[1]).toEqual({ key: "m-noa", name: "Noa" });

    // Renaming the seat renames the linked roster person
    await admin.as.mutation(api.adminEdit.updateMember, { membershipId: (await seatOf(member.userId))._id, displayName: "Omer Tal" });
    expect((await t.run((ctx) => ctx.db.get(tal._id)))?.members[0].name).toBe("Omer Tal");

    // Linking a seat takes the roster name; a roster person can't have two seats
    const friendSeat = await seatOf(friend.userId);
    await admin.as.mutation(api.adminEdit.updateMember, { membershipId: friendSeat._id, familyId: levi._id, memberKey: "m-yossi", role: "admin" });
    expect(await seatOf(friend.userId)).toMatchObject({ familyId: levi._id, memberKey: "m-yossi", displayName: "Yossi", role: "admin" });
    expect(await code(admin.as.mutation(api.adminEdit.updateMember, { membershipId: friendSeat._id, familyId: tal._id, memberKey: "m-omer" }))).toBe("seat_taken");
    expect(await code(admin.as.mutation(api.adminEdit.updateMember, { membershipId: (await seatOf(member.userId))._id, role: "member" }))).toBe("owner_role");

    // Moving a person to another family takes their seat along
    await admin.as.mutation(api.adminEdit.moveFamilyMember, { familyId: levi._id, key: "m-yossi", toFamilyId: tal._id });
    expect(await seatOf(friend.userId)).toMatchObject({ familyId: tal._id, memberKey: "m-yossi" });
    // Removing them from the roster keeps the seat, unlinked
    await admin.as.mutation(api.adminEdit.removeFamilyMember, { familyId: tal._id, key: "m-yossi" });
    expect(await seatOf(friend.userId)).toMatchObject({ familyId: tal._id, memberKey: null, displayName: "Yossi" });
    expect(await auditActions(t)).toEqual(["grant_admin", "update_family_member", "update_family_member", "update_member", "update_member", "move_family_member", "remove_family_member"]);
  });

  it("invites: create, change and revoke with the app's limits", async () => {
    vi.useFakeTimers();
    const { t, admin, tripId } = await setup();
    const [tal] = await familiesOf(t, tripId);
    const code8 = await admin.as.mutation(api.adminEdit.createTripInvite, { tripId, role: "kid", familyId: tal._id, days: 500, maxUses: 50 });
    const invite = (await t.run((ctx) => ctx.db.query("invites").withIndex("by_code", (q) => q.eq("code", code8)).unique()))!;
    expect(invite).toMatchObject({ role: "kid", familyId: tal._id, maxUses: 3, revoked: false });
    expect(invite.expiresAt - Date.now()).toBe(90 * 86_400_000);
    await admin.as.mutation(api.adminEdit.updateInvite, { inviteId: invite._id, role: "member", maxUses: 20, familyId: null, revoked: true });
    expect(await t.run((ctx) => ctx.db.get(invite._id))).toMatchObject({ role: "member", maxUses: 20, familyId: null, revoked: true });
    expect(await code(admin.as.mutation(api.adminEdit.updateInvite, { inviteId: invite._id, expiresAt: Date.now() + 400 * 86_400_000 }))).toBe("expiresAt");
    expect(await auditActions(t)).toEqual(["grant_admin", "create_invite", "update_invite"]);
  });

  it("new content follows the app: event reminders, place dedupe, expense rules, polls with options", async () => {
    vi.useFakeTimers();
    const { t, admin, member, tripId } = await setup();
    const [tal, levi] = await familiesOf(t, tripId);

    // Event: validated like the app, reminder scheduled, nobody pinged unless asked
    expect(await code(admin.as.mutation(api.adminEdit.createEvent, { tripId, input: { title: " ", day: "2099-08-16", startTime: "10:00", participants: { type: "all" } } }))).not.toBe("ok");
    expect(await code(admin.as.mutation(api.adminEdit.createEvent, { tripId, input: { title: "X", day: "2099-08-16", startTime: "10:00", participants: { type: "members", memberIds: ["nobody"] } } }))).toBe("participants");
    const place = await admin.as.mutation(api.adminEdit.createPlace, {
      tripId,
      input: { name: "Villa Rosa", category: "accommodation", address: "Via Roma 1", imageUrl: "https://example.com/v.jpg" },
      favorite: true,
      stayFrom: "2099-08-15",
      stayTo: "2099-08-20",
    });
    expect(place.existed).toBe(false);
    expect(await t.run((ctx) => ctx.db.get(place.id))).toMatchObject({ name: "Villa Rosa", favorite: true, stayFrom: "2099-08-15", stayTo: "2099-08-20", source: "manual" });
    expect((await admin.as.mutation(api.adminEdit.createPlace, { tripId, input: { name: "villa rosa", category: "other" } })).existed).toBe(true);

    const eventId = await admin.as.mutation(api.adminEdit.createEvent, {
      tripId,
      input: { title: "Check in", emoji: "key", day: "2099-08-15", startTime: "15:00", placeId: place.id, participants: { type: "families", familyIds: [tal._id] }, notes: "Code 1234" },
    });
    const event = (await t.run((ctx) => ctx.db.get(eventId)))!;
    expect(event).toMatchObject({ title: "Check in", emoji: "key", placeId: place.id, participants: { type: "families", familyIds: [tal._id] }, notes: "Code 1234" });
    expect(event.reminderJobId).toBeDefined();
    const job = await t.run((ctx) => ctx.db.system.get(event.reminderJobId!));
    expect(job?.name).toBe("events:remind");

    // Full event edit: audience, place link, emoji; the reminder follows the new time
    await admin.as.mutation(api.adminTrips.updateEvent, { eventId, startTime: "16:00", participants: { type: "members", memberIds: ["m-omer", "m-yossi"] }, placeId: null, emoji: "" });
    const moved = (await t.run((ctx) => ctx.db.get(eventId)))!;
    expect(moved).toMatchObject({ startTime: "16:00", participants: { type: "members", memberIds: ["m-omer", "m-yossi"] }, placeId: null });
    expect(moved.emoji).toBeUndefined();
    expect(moved.reminderJobId).not.toBe(event.reminderJobId);

    // Full place edit
    await admin.as.mutation(api.adminTrips.updatePlace, { placeId: place.id, lat: 38.1, lng: 13.3, tips: "Ask for the sea view", stayTo: "", recommendedDurationMin: 90 });
    expect(await t.run((ctx) => ctx.db.get(place.id))).toMatchObject({ lat: 38.1, lng: 13.3, tips: "Ask for the sea view", recommendedDurationMin: 90 });
    expect((await t.run((ctx) => ctx.db.get(place.id)))?.stayTo).toBeUndefined();
    expect(await code(admin.as.mutation(api.adminTrips.updatePlace, { placeId: place.id, stayFrom: "2099-09-01", stayTo: "2099-08-01" }))).toBe("stay_dates");

    // Expenses: payer, split and counts with the app's consistency rule; settlements
    expect(
      await code(admin.as.mutation(api.adminEdit.createExpense, { tripId, payerFamilyId: tal._id, description: "Bad", amount: 10, currency: "EUR", date: "2099-08-16", participantFamilyIds: [tal._id], participantCounts: { [levi._id]: 2 } }))
    ).not.toBe("ok");
    const expenseId = await admin.as.mutation(api.adminEdit.createExpense, { tripId, payerFamilyId: tal._id, description: "Groceries", amount: 120, currency: "EUR", date: "2099-08-16", participantFamilyIds: null });
    await admin.as.mutation(api.adminTrips.updateExpense, { expenseId, payerFamilyId: levi._id, participantFamilyIds: [tal._id, levi._id], participantCounts: { [tal._id]: 3, [levi._id]: 1 } });
    expect(await t.run((ctx) => ctx.db.get(expenseId))).toMatchObject({ payerFamilyId: levi._id, participantFamilyIds: [tal._id, levi._id], participantCounts: { [tal._id]: 3, [levi._id]: 1 } });
    // A new split list without counts drops the stale ones
    await admin.as.mutation(api.adminTrips.updateExpense, { expenseId, participantFamilyIds: [tal._id] });
    expect((await t.run((ctx) => ctx.db.get(expenseId)))?.participantCounts).toBeUndefined();
    const settlement = await admin.as.mutation(api.adminEdit.createExpense, { tripId, kind: "settlement", payerFamilyId: levi._id, description: "settlement", amount: 40.004, currency: "EUR", date: "2099-08-20", participantFamilyIds: [tal._id] });
    expect(await t.run((ctx) => ctx.db.get(settlement))).toMatchObject({ kind: "settlement", amount: 40 });
    expect(await code(admin.as.mutation(api.adminTrips.updateExpense, { expenseId: settlement, participantFamilyIds: [levi._id] }))).toBe("settlement");

    // Polls: options added / renamed / removed (with their votes); one pinned poll
    const ideas = await member.as.mutation(api.polls.addToIdeas, { tripId, label: "Etna" });
    expect(ideas).toBe("added");
    const pollId = await admin.as.mutation(api.adminEdit.createPoll, { tripId, question: "Dinner?", options: [{ label: "Pizza" }, { label: "Sushi" }] });
    const created = (await t.run((ctx) => ctx.db.get(pollId)))!;
    await member.as.mutation(api.polls.vote, { tripId, pollId, optionId: created.options[1].id });
    await admin.as.mutation(api.adminTrips.updatePoll, { pollId, pinned: true, options: [{ id: created.options[0].id, label: "Pizza al taglio" }, { label: "Pasta", placeId: place.id }] });
    const poll = (await t.run((ctx) => ctx.db.get(pollId)))!;
    expect(poll.options.map((option) => option.label)).toEqual(["Pizza al taglio", "Pasta"]);
    expect(poll.options[1].placeId).toBe(place.id);
    expect(await t.run((ctx) => ctx.db.query("pollVotes").collect())).toHaveLength(0);
    const pinned = await t.run((ctx) => ctx.db.query("polls").withIndex("by_trip", (q) => q.eq("tripId", tripId)).collect());
    expect(pinned.filter((row) => row.pinned).map((row) => row._id)).toEqual([pollId]);
    const rows = await admin.as.query(api.adminTrips.tripPolls, { tripId });
    expect(rows.find((row) => row.id === pollId)?.options[0]).toMatchObject({ label: "Pizza al taglio", votes: 0, voters: [] });

    expect(await auditActions(t)).toEqual([
      "grant_admin",
      "create_place",
      "create_event",
      "update_event",
      "update_place",
      "create_expense",
      "update_expense",
      "update_expense",
      "create_expense",
      "create_poll",
      "update_poll",
    ]);
  });

  it("documents: visibility changes are audited; guest uploads can't become private", async () => {
    const { t, admin, member, guest, tripId } = await setup();
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["x"])));
    const documentId = await member.as.mutation(api.documents.create, { tripId, storageId, name: "tickets.pdf", visibility: "private" });
    await admin.as.mutation(api.adminTrips.updateDocument, { documentId, visibility: "shared", name: "Flight tickets.pdf" });
    expect(await t.run((ctx) => ctx.db.get(documentId))).toMatchObject({ visibility: "shared", name: "Flight tickets.pdf" });
    const guestDoc = await t.run((ctx) =>
      ctx.db.insert("documents", { tripId, ownerId: guest.userId, ownerName: "Kid", visibility: "shared", name: "k.png", storageId, contentType: "image/png", size: 1, createdAt: 1 })
    );
    expect(await code(admin.as.mutation(api.adminTrips.updateDocument, { documentId: guestDoc, visibility: "private" }))).toBe("owner_is_guest");
    const log = await admin.as.query(api.admin.auditLog, {});
    expect(log[0]).toMatchObject({ action: "update_document" });
    expect(log[0].detail).toMatch(/visibility private -> shared/);
  });
});

describe("admin edits are applied and audited", () => {
  it("trip fields, roles, ownership and removal", async () => {
    vi.useFakeTimers();
    const { t, admin, member, friend, tripId, seatOf } = await setup();
    const friendSeat = await seatOf(friend.userId);

    await admin.as.mutation(api.adminTrips.updateTrip, { tripId, name: "Sicily 2099", currency: "usd", timezone: "Europe/Paris", startDate: "2099-08-17" });
    const trip = (await t.run((ctx) => ctx.db.get(tripId)))!;
    expect(trip).toMatchObject({ name: "Sicily 2099", currency: "USD", timezone: "Europe/Paris", startDate: "2099-08-17", endDate: "2099-08-26" });
    expect(trip.stops[0]).toMatchObject({ currency: "USD", timezone: "Europe/Paris", startDate: "2099-08-17" });
    expect(await code(admin.as.mutation(api.adminTrips.updateTrip, { tripId, timezone: "Mars/Olympus" }))).toBe("timezone");

    await admin.as.mutation(api.adminTrips.updateMembership, { membershipId: friendSeat._id, role: "kid" });
    expect((await seatOf(friend.userId)).role).toBe("kid");
    const ownerSeat = await seatOf(member.userId);
    expect(await code(admin.as.mutation(api.adminTrips.updateMembership, { membershipId: ownerSeat._id, role: "member" }))).toBe("owner_role");

    await admin.as.mutation(api.adminTrips.transferOwner, { tripId, membershipId: friendSeat._id });
    expect((await t.run((ctx) => ctx.db.get(tripId)))?.ownerId).toBe(friend.userId);
    expect((await seatOf(friend.userId)).role).toBe("owner");
    expect((await seatOf(member.userId)).role).toBe("admin");

    await admin.as.mutation(api.adminTrips.removeMember, { membershipId: (await seatOf(member.userId))._id });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await member.as.query(api.trips.mine, {})).toHaveLength(0);

    await admin.as.mutation(api.adminTrips.updateTrip, { tripId, status: "archived" });
    expect((await t.run((ctx) => ctx.db.get(tripId)))?.status).toBe("archived");

    const actions = await auditActions(t);
    expect(actions).toEqual(["grant_admin", "update_trip", "update_membership", "transfer_owner", "remove_member", "update_trip"]);
    const log = await admin.as.query(api.admin.auditLog, {});
    expect(log.find((row) => row.action === "update_trip" && row.detail?.includes("startDate"))?.detail).toMatch(/shifted 2d/);
  });

  it("content edits and deletions clean up like the app does (votes, files, event links)", async () => {
    const { t, admin, member, tripId } = await setup();
    const place = await member.as.mutation(api.places.add, { tripId, input: { name: "Beach", category: "beach", imageUrl: "https://example.com/b.jpg" } });
    const eventId = await member.as.mutation(api.events.add, {
      tripId,
      input: { title: "Swim", day: "2099-08-16", startTime: "10:00", placeId: place.id, participants: { type: "all" } },
    });
    const pollId = await member.as.mutation(api.polls.create, { tripId, question: "Q?", options: [{ label: "A" }] });
    const [poll] = await member.as.query(api.polls.list, { tripId });
    await member.as.mutation(api.polls.vote, { tripId, pollId, optionId: poll.options[0].id });
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["secret"])));
    const documentId = await member.as.mutation(api.documents.create, { tripId, storageId, name: "passport.pdf", visibility: "private" });

    // Private files have no link in the list; opening one is audited
    const docs = await admin.as.query(api.adminTrips.tripDocuments, { tripId });
    expect(docs[0]).toMatchObject({ name: "passport.pdf", visibility: "private", url: null });
    expect(await admin.as.mutation(api.adminTrips.openDocument, { documentId })).toMatch(/^https?:/);

    await admin.as.mutation(api.adminTrips.updateEvent, { eventId, title: "Morning swim", startTime: "09:30" });
    expect(await t.run((ctx) => ctx.db.get(eventId))).toMatchObject({ title: "Morning swim", startTime: "09:30" });
    await admin.as.mutation(api.adminTrips.deletePlace, { placeId: place.id });
    expect((await t.run((ctx) => ctx.db.get(eventId)))?.placeId).toBeNull();
    await admin.as.mutation(api.adminTrips.deleteEvent, { eventId });
    await admin.as.mutation(api.adminTrips.updatePoll, { pollId, closed: true });
    await admin.as.mutation(api.adminTrips.deletePoll, { pollId });
    await admin.as.mutation(api.adminTrips.deleteDocument, { documentId });

    const left = await t.run(async (ctx) => ({
      event: await ctx.db.get(eventId),
      poll: await ctx.db.get(pollId),
      votes: (await ctx.db.query("pollVotes").collect()).length,
      doc: await ctx.db.get(documentId),
      file: await ctx.storage.getUrl(storageId),
    }));
    expect(left).toEqual({ event: null, poll: null, votes: 0, doc: null, file: null });
    expect(await auditActions(t)).toEqual([
      "grant_admin",
      "open_private_document",
      "update_event",
      "delete_place",
      "delete_event",
      "update_poll",
      "delete_poll",
      "delete_document",
    ]);
  });

  it("view as: shows what the member sees — never other members' private files or anyone's chats", async () => {
    const { t, admin, member, friend, tripId, seatOf } = await setup();
    const file = () => t.run((ctx) => ctx.storage.store(new Blob(["x"])));
    await member.as.mutation(api.documents.create, { tripId, storageId: await file(), name: "dana-private.pdf", visibility: "private" });
    await friend.as.mutation(api.documents.create, { tripId, storageId: await file(), name: "yossi-private.pdf", visibility: "private" });
    await friend.as.mutation(api.documents.create, { tripId, storageId: await file(), name: "tickets.pdf", visibility: "shared" });
    await t.run((ctx) => ctx.db.insert("chatSessions", { tripId, ownerId: friend.userId, title: "secret plans", createdAt: 1, updatedAt: 1 }));

    const view = await admin.as.query(api.adminTrips.viewAs, { tripId, membershipId: (await seatOf(friend.userId))._id });
    expect(view.documents.map((doc) => doc.name).sort()).toEqual(["tickets.pdf", "yossi-private.pdf"]);
    expect(view.as.role).toBe("member");
    expect(view.can.manageMembers).toBe(false);
    expect(view.chatSessionCount).toBe(1);
    expect(JSON.stringify(view)).not.toContain("secret plans");
  });

  it("users: rename everywhere, delete an account like 'delete my account' does", async () => {
    vi.useFakeTimers();
    const { t, admin, member, friend, tripId, seatOf } = await setup();
    // Give Dana a real Better Auth identity (user + sign-in method + session) in the component
    const identity = await t.run(async (ctx) => {
      const user = (await ctx.runMutation(components.betterAuth.adapter.create, {
        input: { model: "user", data: { name: "Dana", email: "dana@example.com", emailVerified: true, createdAt: 1, updatedAt: 1 } },
      })) as { _id: string };
      await ctx.runMutation(components.betterAuth.adapter.create, {
        input: { model: "account", data: { accountId: "google-123", providerId: "google", userId: user._id, createdAt: 1, updatedAt: 1 } },
      });
      await ctx.runMutation(components.betterAuth.adapter.create, {
        input: { model: "session", data: { token: "tok", expiresAt: Date.now() + 1e9, userId: user._id, createdAt: 1, updatedAt: 1 } },
      });
      await ctx.db.patch(member.userId, { authId: user._id });
      return user._id;
    });
    const identityRows = () =>
      t.run(async (ctx) => {
        const count = async (model: "user" | "account" | "session", field: "_id" | "userId") =>
          ((await ctx.runQuery(components.betterAuth.adapter.findMany, { model, where: [{ field, value: identity }], paginationOpts: { numItems: 10, cursor: null } })) as { page: unknown[] }).page.length;
        return { user: await count("user", "_id"), account: await count("account", "userId"), session: await count("session", "userId") };
      });
    expect(await identityRows()).toEqual({ user: 1, account: 1, session: 1 });
    expect((await admin.as.query(api.adminUsers.userDetail, { userId: member.userId }))?.providers.map((p) => p.provider)).toEqual(["google"]);

    await admin.as.mutation(api.adminUsers.updateUser, { userId: friend.userId, name: "Yossi Levi" });
    expect((await t.run((ctx) => ctx.db.get(friend.userId)))?.name).toBe("Yossi Levi");
    expect((await seatOf(friend.userId)).displayName).toBe("Yossi Levi");

    const detail = (await admin.as.query(api.adminUsers.userDetail, { userId: member.userId }))!;
    expect(detail.trips).toHaveLength(1);
    expect(detail.trips[0]).toMatchObject({ role: "owner", isOwner: true });
    expect(detail).not.toHaveProperty("authId");

    expect(await code(admin.as.mutation(api.adminUsers.deleteUser, { userId: admin.userId, confirm: "owner@example.com" }))).toBe("cannot_delete_self");
    expect(await code(admin.as.mutation(api.adminUsers.deleteUser, { userId: member.userId, confirm: "wrong" }))).toBe("confirmation");
    const email = (await t.run((ctx) => ctx.db.get(member.userId)))!.email!;
    await admin.as.mutation(api.adminUsers.deleteUser, { userId: member.userId, confirm: email.toUpperCase() });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const after = await t.run(async (ctx) => ({ user: await ctx.db.get(member.userId), trip: await ctx.db.get(tripId) }));
    expect(after.user).toBeNull();
    expect(await identityRows()).toEqual({ user: 0, account: 0, session: 0 });
    // The trip passed to the remaining adult, as in the app's own account deletion
    expect(after.trip?.ownerId).toBe(friend.userId);
    expect(await auditActions(t)).toEqual(["grant_admin", "update_user", "delete_user"]);
  });
});

describe("push announcements", () => {
  it("counts recipients, sends through Expo, and audits the send and its result", async () => {
    vi.useFakeTimers();
    const { t, admin, member, friend, tripId } = await setup();
    await member.as.mutation(api.push.registerApp, { token: "ExponentPushToken[device-000001]", platform: "ios", locale: "he" });
    await friend.as.mutation(api.push.registerApp, { token: "ExponentPushToken[device-000002]", platform: "android", locale: "en" });
    await admin.as.mutation(api.push.registerApp, { token: "ExponentPushToken[device-000003]", platform: "ios", locale: "en" });

    expect(await admin.as.query(api.adminPush.pushRecipients, { target: { kind: "trip", tripId } })).toMatchObject({ users: 2, devices: 2, ios: 1, android: 1 });
    expect(await admin.as.query(api.adminPush.pushRecipients, { target: { kind: "everyone" } })).toMatchObject({ devices: 3 });
    expect(await admin.as.query(api.adminPush.pushRecipients, { target: { kind: "user", userId: friend.userId } })).toMatchObject({ devices: 1 });

    const sent: { to: string; title: string; body?: string; data: { url: string } }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: string }) => {
        const messages = JSON.parse(init.body) as typeof sent;
        sent.push(...messages);
        return new Response(JSON.stringify({ data: messages.map(() => ({ status: "ok" })) }), { status: 200 });
      })
    );
    expect(await code(admin.as.mutation(api.adminPush.sendPush, { target: { kind: "trip", tripId }, title: "  ", body: "" }))).toBe("title");
    await admin.as.mutation(api.adminPush.sendPush, { target: { kind: "trip", tripId }, title: "New feature", body: "Try the map" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(sent.map((m) => m.to).sort()).toEqual(["ExponentPushToken[device-000001]", "ExponentPushToken[device-000002]"]);
    expect(sent[0]).toMatchObject({ title: "New feature", body: "Try the map", data: { url: `/t/${tripId}` } });
    const log = await admin.as.query(api.admin.auditLog, {});
    expect(log.slice(0, 2).map((row) => row.action)).toEqual(["push_result", "send_push"]);
    expect(log[0].detail).toBe("delivered to 2 of 2 devices");
  });

  it("sends each language's message only to devices in that app language", async () => {
    vi.useFakeTimers();
    const { t, admin, member, friend } = await setup();
    await member.as.mutation(api.push.registerApp, { token: "ExponentPushToken[device-000001]", platform: "ios", locale: "he" });
    await friend.as.mutation(api.push.registerApp, { token: "ExponentPushToken[device-000002]", platform: "android", locale: "en" });
    await admin.as.mutation(api.push.registerApp, { token: "ExponentPushToken[device-000003]", platform: "ios", locale: "fr-FR" });

    const counts = await admin.as.query(api.adminPush.pushRecipients, { target: { kind: "everyone" } });
    // An unsupported locale counts as English (the app's fallback)
    expect(counts.byLanguage).toMatchObject({ he: { devices: 1 }, en: { devices: 2 }, ar: { devices: 0 }, es: { devices: 0 } });

    const sent: { to: string; title: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: string }) => {
        const messages = JSON.parse(init.body) as typeof sent;
        sent.push(...messages);
        return new Response(JSON.stringify({ data: messages.map(() => ({ status: "ok" })) }), { status: 200 });
      })
    );
    await admin.as.mutation(api.adminPush.sendPush, {
      target: { kind: "everyone" },
      messages: [
        { lang: "he", title: "שלום", body: "" },
        { lang: "ar", title: "مرحبا", body: "" },
      ],
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    // Hebrew went to the Hebrew device only; Arabic had no devices; English was not written, so not sent
    expect(sent).toEqual([expect.objectContaining({ to: "ExponentPushToken[device-000001]", title: "שלום" })]);
    expect(await code(admin.as.mutation(api.adminPush.sendPush, { target: { kind: "everyone" }, messages: [{ lang: "en", title: " ", body: "" }] }))).toBe("title");
  });
});

describe("reports queue", () => {
  it("lists open reports and marks them reviewed (audited)", async () => {
    const { t, admin, member, tripId } = await setup();
    await member.as.mutation(api.reports.submit, { tripId, kind: "place", targetId: "p1", excerpt: "Bad place", reason: "spam" });
    const [report] = await admin.as.query(api.adminReports.listReports, { status: "open" });
    expect(report).toMatchObject({ kind: "place", excerpt: "Bad place", reporterName: "Dana", tripName: "Sicily summer" });
    await admin.as.mutation(api.adminReports.resolveReport, { reportId: report.id, status: "reviewed" });
    expect(await admin.as.query(api.adminReports.listReports, { status: "open" })).toHaveLength(0);
    expect(await auditActions(t)).toContain("resolve_report");
  });
});

describe("presence heartbeat", () => {
  it("throttles profile writes to one per 5 minutes and keeps one userDays row per day", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-20T10:00:00Z"));
    const { t, member } = await setup();
    const beat = (over: Record<string, string> = {}) => member.as.mutation(api.presence.heartbeat, { platform: "ios", appVersion: "1.4.0", country: "il", ...over });

    expect(await beat()).toEqual({ written: true });
    expect(await t.run((ctx) => ctx.db.get(member.userId))).toMatchObject({ platform: "ios", appVersion: "1.4.0", country: "IL", lastSeenAt: Date.parse("2026-11-20T10:00:00Z") });

    vi.setSystemTime(new Date("2026-11-20T10:03:00Z"));
    expect(await beat()).toEqual({ written: false });
    // A changed app version is written even inside the window
    expect(await beat({ appVersion: "1.5.0" })).toEqual({ written: true });
    vi.setSystemTime(new Date("2026-11-20T10:09:00Z"));
    expect(await beat({ appVersion: "1.5.0" })).toEqual({ written: true });
    // Junk country codes are ignored
    await beat({ appVersion: "1.5.0", country: "Israel" });
    expect((await t.run((ctx) => ctx.db.get(member.userId)))?.country).toBe("IL");

    vi.setSystemTime(new Date("2026-11-21T08:00:00Z"));
    await beat();
    const days = await t.run((ctx) => ctx.db.query("userDays").withIndex("by_user_day", (q) => q.eq("userId", member.userId)).collect());
    expect(days.map((row) => row.day)).toEqual(["2026-11-20", "2026-11-21"]);
    expect(await code(t.mutation(api.presence.heartbeat, { platform: "ios" }))).toBe("unauthenticated");
  });
});

describe("retention math", () => {
  const users = [
    { id: "a", signupDay: "2026-11-02" }, // Monday
    { id: "b", signupDay: "2026-11-02" },
    { id: "c", signupDay: "2026-11-04" },
    { id: "d", signupDay: "2026-11-20" }, // too recent for D7
    { id: "old", signupDay: "2026-10-01" }, // before tracking started: ignored
  ];
  const activity = new Map<string, Set<string>>([
    ["a", new Set(["2026-11-02", "2026-11-03", "2026-11-09"])],
    ["b", new Set(["2026-11-02"])],
    ["c", new Set(["2026-11-04", "2026-11-11", "2026-11-12"])],
    ["d", new Set(["2026-11-20", "2026-11-21"])],
    ["old", new Set(["2026-11-03"])],
  ]);
  const today = "2026-11-24";

  it("Dn counts only users old enough, active exactly n days after sign-up", () => {
    const [d1, d7, d30] = dayRetention(users, activity, today, "2026-11-01");
    expect(d1).toEqual({ n: 1, eligible: 4, retained: 2, rate: 0.5 }); // a (11-03), d (11-21)
    expect(d7).toEqual({ n: 7, eligible: 3, retained: 2, rate: 2 / 3 }); // a (11-09), c (11-11); d too new
    expect(d30).toEqual({ n: 30, eligible: 0, retained: 0, rate: null });
    expect(dayRetention(users, activity, today, null)[0].eligible).toBe(0);
  });

  it("weekly cohorts by sign-up Monday", () => {
    expect(weekStart("2026-11-04")).toBe("2026-11-02");
    expect(weekStart("2026-11-02")).toBe("2026-11-02");
    expect(weekStart("2026-11-08")).toBe("2026-11-02");
    const cohorts = weeklyCohorts(users, activity, today, "2026-11-01", 4);
    expect(cohorts.map((cohort) => cohort.week)).toEqual(["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"]);
    expect(cohorts[0]).toEqual({ week: "2026-11-02", size: 3, weeks: [1, 2 / 3, 0, 0] });
    expect(cohorts[2]).toEqual({ week: "2026-11-16", size: 1, weeks: [1, 0, null, null] });
    expect(cohorts[3].weeks).toEqual([0, null, null, null]);
  });

  it("the retention query reads seeded userDays end to end", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-24T12:00:00Z"));
    const { t, admin } = await setup();
    const ids: Id<"users">[] = [];
    for (const [index, signup] of ["2026-11-02", "2026-11-02"].entries()) {
      ids.push(
        await t.run((ctx) =>
          ctx.db.insert("users", { authId: `seed-${index}`, name: `S${index}`, guest: false, createdAt: Date.parse(`${signup}T09:00:00Z`), updatedAt: 0 })
        )
      );
    }
    await t.run(async (ctx) => {
      for (const day of ["2026-11-02", "2026-11-03", "2026-11-09"]) await ctx.db.insert("userDays", { userId: ids[0], day, platform: "ios" });
      await ctx.db.insert("userDays", { userId: ids[1], day: "2026-11-02", platform: "android" });
    });
    const result = await admin.as.query(api.adminAnalytics.retention, {});
    expect(result.trackingStart).toBe("2026-11-02");
    // The setup's own users signed up "today" (fake clock) and only count toward nothing yet
    expect(result.points[0]).toMatchObject({ n: 1, eligible: 2, retained: 1, rate: 0.5 });
    expect(result.points[1]).toMatchObject({ n: 7, eligible: 2, retained: 1 });
    const growth = await admin.as.query(api.adminAnalytics.growth, { days: 30 });
    expect(growth.days.find((row) => row.day === "2026-11-02")).toMatchObject({ accounts: 2, dau: 2 });
    const dashboard = await admin.as.query(api.adminAnalytics.dashboard, {});
    expect(dashboard.users).toMatchObject({ total: 6, guests: 1 });
    expect(dashboard.trips).toMatchObject({ total: 1, active: 1 });
  });
});
