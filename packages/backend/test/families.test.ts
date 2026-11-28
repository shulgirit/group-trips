import { describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { makeTest, tripInput, userClient } from "./setup";

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (error: { data?: { code?: string; detail?: string } }) => error.data?.detail ?? error.data?.code ?? String(error)
  );

/** Owner's trip (families f-tal, f-levi) with a member who joined and claimed a seat in the Levi family. */
async function setup() {
  const t = makeTest();
  const owner = await userClient(t, { name: "Omer" });
  const tripId = await owner.as.mutation(api.trips.create, { input: tripInput() });
  const invite = await t.run(async (ctx) => (await ctx.db.query("invites").withIndex("by_trip", (q) => q.eq("tripId", tripId)).first())!.code);
  const member = await userClient(t, { name: "Yossi" });
  await member.as.mutation(api.invites.redeem, { code: invite });
  const families = () => t.run((ctx) => ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", tripId)).collect());
  const levi = (await families()).find((family) => family.key === "f-levi")!;
  const seat = await t.run(async (ctx) => (await ctx.db.query("memberships").withIndex("by_trip_user", (q) => q.eq("tripId", tripId).eq("userId", member.userId)).unique())!);
  await t.run((ctx) => ctx.db.patch(seat._id, { familyId: levi._id, memberKey: levi.members[0].key }));
  return { t, owner, member, tripId, families, levi, seatId: seat._id };
}

describe("families: quick edit by organizers", () => {
  it("adds a family with adults and kids (ages kept, keys generated)", async () => {
    const { owner, tripId, families } = await setup();
    const id = await owner.as.mutation(api.families.save, {
      tripId,
      name: " Mizrahi ",
      members: [
        { name: "Dana" },
        { name: "Roni", kid: true, age: 7 },
        { name: "   " },
      ],
    });
    const added = (await families()).find((family) => family._id === id)!;
    expect(added.name).toBe("Mizrahi");
    expect(added.members.map((member) => [member.name, member.kid ?? false, member.age ?? null])).toEqual([
      ["Dana", false, null],
      ["Roni", true, 7],
    ]);
    expect(new Set(added.members.map((member) => member.key)).size).toBe(2);
    expect((await families()).length).toBe(3);
  });

  it("edits a family, keeps existing keys and unlinks the seat of a removed person", async () => {
    const { t, owner, tripId, levi, seatId } = await setup();
    const [claimed, ...rest] = levi.members;
    await owner.as.mutation(api.families.save, {
      tripId,
      familyId: levi._id,
      name: "Levi family",
      members: [...rest.map((member) => ({ key: member.key, name: member.name })), { name: "New baby", kid: true, age: 0 }],
    });
    const after = await t.run((ctx) => ctx.db.get(levi._id));
    expect(after!.name).toBe("Levi family");
    expect(after!.members.some((member) => member.key === claimed.key)).toBe(false);
    for (const member of rest) expect(after!.members.some((row) => row.key === member.key)).toBe(true);
    const seat = await t.run((ctx) => ctx.db.get(seatId));
    expect(seat!.familyId).toBe(levi._id);
    expect(seat!.memberKey).toBeNull();
  });

  it("is for organizers only and validates input", async () => {
    const { owner, member, tripId, levi } = await setup();
    expect(await code(member.as.mutation(api.families.save, { tripId, name: "X", members: [{ name: "A" }] }))).toBe("forbidden");
    expect(await code(member.as.mutation(api.families.remove, { tripId, familyId: levi._id }))).toBe("forbidden");
    expect(await code(owner.as.mutation(api.families.save, { tripId, name: " ", members: [{ name: "A" }] }))).toBe("family_name");
    expect(await code(owner.as.mutation(api.families.save, { tripId, name: "X", members: [{ name: " " }] }))).toBe("family_empty");
  });

  it("removes a family, unlinking its seats and invites; refuses while expenses point at it", async () => {
    const { t, owner, tripId, families, levi, seatId } = await setup();
    const tal = (await families()).find((family) => family.key === "f-tal")!;
    const expense = await t.run((ctx) =>
      ctx.db.insert("expenses", { tripId, payerFamilyId: levi._id, description: "Fuel", amount: 10, currency: "EUR", date: "2026-08-16", participantFamilyIds: null, createdAt: 1 })
    );
    expect(await code(owner.as.mutation(api.families.remove, { tripId, familyId: levi._id }))).toBe("family_in_use");
    await t.run((ctx) => ctx.db.delete(expense));

    await owner.as.mutation(api.families.remove, { tripId, familyId: levi._id });
    const left = await families();
    expect(left.map((family) => family._id)).toEqual([tal._id]);
    const seat = await t.run((ctx) => ctx.db.get(seatId));
    expect([seat!.familyId, seat!.memberKey]).toEqual([null, null]);
    const invites = await t.run((ctx) => ctx.db.query("invites").withIndex("by_trip", (q) => q.eq("tripId", tripId)).collect());
    expect(invites.some((invite) => invite.familyId === (levi._id as Id<"families">))).toBe(false);
  });
});

describe("trips.rename", () => {
  it("lets organizers rename the trip, and nobody else", async () => {
    const { t, owner, member, tripId } = await setup();
    await owner.as.mutation(api.trips.rename, { tripId, name: "  חוצה ישראל " });
    expect((await t.run((ctx) => ctx.db.get(tripId)))!.name).toBe("חוצה ישראל");
    expect(await code(member.as.mutation(api.trips.rename, { tripId, name: "X" }))).toBe("forbidden");
    expect(await code(owner.as.mutation(api.trips.rename, { tripId, name: "  " }))).toBe("name");
  });
});
