"use client";

import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { BOT_AVATARS } from "@together/shared/avatars";
import { familyColors } from "@together/shared/tokens";
import { AI_RULES, FAMILY_COLORS } from "@together/shared/trip-doc";
import { PERSONA_GLYPHS, TRIP_GLYPHS } from "@/components/ui/Icon";
import { useAction, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Area, changed, Check, FormDialog, GlyphPick, MultiPick, Num, numOrNull, numText, Row, Section, Select, Text, uid } from "./forms";
import { Badge, Button, Notice } from "./ui";

/** Edit / create dialogs for every part of a trip in the admin panel. Each mounts fresh when opened. */

export type TripDetail = NonNullable<FunctionReturnType<typeof api.adminTrips.tripDetail>>;
export type EventRow = FunctionReturnType<typeof api.adminTrips.tripEvents>[number];
export type PlaceRow = FunctionReturnType<typeof api.adminTrips.tripPlaces>[number];
export type ExpenseRow = FunctionReturnType<typeof api.adminTrips.tripExpenses>[number];
export type PollRow = FunctionReturnType<typeof api.adminTrips.tripPolls>[number];
export type DocumentRow = FunctionReturnType<typeof api.adminTrips.tripDocuments>[number];
type Family = TripDetail["families"][number];
type Person = Family["members"][number];
type Member = TripDetail["members"][number];
type Invite = TripDetail["invites"][number];

export const PLACE_CATEGORIES = ["attraction", "restaurant", "beach", "icecream", "shopping", "supermarket", "viewpoint", "parking", "accommodation", "sport", "other"] as const;
const EVENT_GLYPHS = ["plane", "hotel", "car", "ticket", "dining", "pin", "luggage", "users", "heart"];
const GROUP_KINDS = ["families", "friends", "couple", "other"] as const;
const PRESETS = ["butler", "pilot", "buddy", "guide", "custom"] as const;
const opts = <V extends string>(values: readonly V[]) => values.map((value) => ({ value, label: value }));

export const familyHex = (color: string) => familyColors[color] ?? color;

/** Currencies offered for expenses: the trip's list, or the stops' currencies plus ILS (the app's default). */
export function offeredCurrencies(detail: TripDetail, extra?: string) {
  const base = detail.settings.currencies ?? [...detail.settings.stops.map((s) => s.currency), "ILS"];
  return [...new Set([...base, ...(extra ? [extra] : [])])];
}

// ─── trip settings ─────────────────────────────────────────────────

type Close = { onClose: () => void };

export function TripBasicsDialog({ detail, onClose }: { detail: TripDetail } & Close) {
  const updateTrip = useMutation(api.adminTrips.updateTrip);
  const { trip } = detail;
  const initial = {
    name: trip.name,
    emoji: trip.emoji,
    coverImage: trip.coverImage ?? "",
    tentative: trip.tentative,
    datesApproximate: detail.settings.datesApproximate,
    membersCanDeletePlaces: trip.membersCanDeletePlaces,
  };
  const [form, setForm] = useState(initial);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [key]: value }));
  return (
    <FormDialog
      title="Trip basics"
      onClose={onClose}
      onSubmit={async () => {
        const diff = changed(initial, form);
        if (!Object.keys(diff).length) return;
        await updateTrip({ tripId: trip.id, ...diff, ...(diff.coverImage !== undefined ? { coverImage: diff.coverImage || null } : {}) });
      }}
    >
      <Text label="Name" value={form.name} onChange={(v) => set("name", v)} required maxLength={80} />
      <GlyphPick label="Icon" value={form.emoji} onChange={(v) => set("emoji", v)} keys={TRIP_GLYPHS.map((g) => g.key)} hint="The trip's glyph in lists and the header." />
      <Text label="Cover image URL" type="url" value={form.coverImage} onChange={(v) => set("coverImage", v)} hint="https only. Also becomes the first stop's photo. Empty = no cover." />
      {form.coverImage && /^https:\/\//.test(form.coverImage) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={form.coverImage} alt="" className="h-28 w-full rounded-md border border-cream-200 object-cover" />
      )}
      <Section title="Flags">
        <Check
          label="Tentative (AI plan not yet published)"
          checked={form.tentative}
          onChange={(v) => set("tentative", v)}
          hint="Tentative trips are private to the creator and send no reminders. Unchecking publishes: invite links appear if none exist and reminders start."
        />
        <Check label="Dates are approximate" checked={form.datesApproximate} onChange={(v) => set("datesApproximate", v)} hint="Shows the 'confirm your dates' prompt in the app." />
        <Check label="Members may delete places" checked={form.membersCanDeletePlaces} onChange={(v) => set("membersCanDeletePlaces", v)} />
      </Section>
      <p className="text-xs text-ink-500">Status (active / archived) is changed with the Archive / Restore button at the top of the page.</p>
    </FormDialog>
  );
}

export function TripDatesDialog({ detail, onClose }: { detail: TripDetail } & Close) {
  const updateTrip = useMutation(api.adminTrips.updateTrip);
  const { trip } = detail;
  const initial = { startDate: trip.startDate, endDate: trip.endDate, timezone: trip.timezone };
  const [form, setForm] = useState(initial);
  const shifting = form.startDate !== initial.startDate;
  return (
    <FormDialog title="Dates and time zone" onClose={onClose} onSubmit={async () => {
      const diff = changed(initial, form);
      if (Object.keys(diff).length) await updateTrip({ tripId: trip.id, ...diff });
    }}>
      <Row>
        <Text label="Start date" type="date" value={form.startDate} onChange={(v) => setForm({ ...form, startDate: v })} required />
        <Text label="End date" type="date" value={form.endDate} onChange={(v) => setForm({ ...form, endDate: v })} required hint="Changes the last stop's end date." />
      </Row>
      {shifting && <Notice tone="amber">Moving the start shifts the whole trip by the same number of days: every stop, event, stay and reminder. The departure time is cleared (as in the app).</Notice>}
      <Text label="Time zone (IANA)" value={form.timezone} onChange={(v) => setForm({ ...form, timezone: v })} required hint="e.g. Europe/Rome. Sets the first stop's zone; every reminder is rescheduled." />
      <p className="text-xs text-ink-500">To change several stops at once, use Edit itinerary.</p>
    </FormDialog>
  );
}

type Stop = TripDetail["settings"]["stops"][number];

export function TripStopsDialog({ detail, onClose }: { detail: TripDetail } & Close) {
  const updateTrip = useMutation(api.adminTrips.updateTrip);
  const [stops, setStops] = useState<(Omit<Stop, "lat" | "lng"> & { lat: string; lng: string })[]>(
    detail.settings.stops.map((stop) => ({ ...stop, lat: String(stop.lat), lng: String(stop.lng) }))
  );
  const patch = (index: number, value: Partial<(typeof stops)[number]>) => setStops((current) => current.map((stop, i) => (i === index ? { ...stop, ...value } : stop)));
  const move = (index: number, by: number) =>
    setStops((current) => {
      const next = [...current];
      const [row] = next.splice(index, 1);
      next.splice(index + by, 0, row);
      return next;
    });
  return (
    <FormDialog
      wide
      title="Itinerary"
      subtitle="Stops in order. The first stop is the trip's destination, time zone, currency and cover; the trip runs from the first start to the last end. Events are not moved (use Dates to shift everything)."
      onClose={onClose}
      onSubmit={() =>
        updateTrip({
          tripId: detail.trip.id,
          stops: stops.map(({ lat, lng, coverImage, country, placeId, ...stop }) => ({
            ...stop,
            lat: Number(lat),
            lng: Number(lng),
            coverImage: coverImage?.trim() || null,
            currency: stop.currency.trim().toUpperCase(),
            ...(country?.trim() ? { country: country.trim() } : {}),
            ...(placeId ? { placeId } : {}),
          })),
        })
      }
    >
      {stops.map((stop, index) => (
        <Section key={stop.id} title={`Stop ${index + 1}${index === 0 ? " (destination)" : ""}`}>
          <Row cols={3}>
            <Text label="Name" value={stop.label} onChange={(v) => patch(index, { label: v })} required maxLength={80} />
            <Text label="Region" value={stop.region} onChange={(v) => patch(index, { region: v })} maxLength={80} />
            <Text label="Country (ISO)" value={stop.country ?? ""} onChange={(v) => patch(index, { country: v })} maxLength={80} />
          </Row>
          <Row cols={4}>
            <Text label="From" type="date" value={stop.startDate} onChange={(v) => patch(index, { startDate: v })} required />
            <Text label="To" type="date" value={stop.endDate} onChange={(v) => patch(index, { endDate: v })} required />
            <Text label="Time zone" value={stop.timezone} onChange={(v) => patch(index, { timezone: v })} required />
            <Text label="Currency" value={stop.currency} onChange={(v) => patch(index, { currency: v.toUpperCase() })} required maxLength={3} />
          </Row>
          <Row cols={3}>
            <Num label="Latitude" value={stop.lat} onChange={(v) => patch(index, { lat: v })} />
            <Num label="Longitude" value={stop.lng} onChange={(v) => patch(index, { lng: v })} />
            <Text label="Photo URL" type="url" value={stop.coverImage ?? ""} onChange={(v) => patch(index, { coverImage: v })} />
          </Row>
          <div className="flex justify-end gap-1">
            <Button variant="ghost" disabled={index === 0} onClick={() => move(index, -1)} title="Move up">
              <ArrowUp size={14} />
            </Button>
            <Button variant="ghost" disabled={index === stops.length - 1} onClick={() => move(index, 1)} title="Move down">
              <ArrowDown size={14} />
            </Button>
            <Button variant="danger" disabled={stops.length === 1} onClick={() => setStops(stops.filter((_, i) => i !== index))}>
              <Trash2 size={14} /> Remove stop
            </Button>
          </div>
        </Section>
      ))}
      <Button
        onClick={() => {
          const last = stops[stops.length - 1];
          setStops([...stops, { ...last, id: uid("s"), label: "", placeId: undefined, coverImage: null, startDate: last.endDate, endDate: last.endDate }]);
        }}
      >
        <Plus size={14} /> Add stop
      </Button>
    </FormDialog>
  );
}

export function TripMoneyDialog({ detail, onClose }: { detail: TripDetail } & Close) {
  const updateTrip = useMutation(api.adminTrips.updateTrip);
  const s = detail.settings;
  const [currency, setCurrency] = useState(detail.trip.currency);
  const [useDefault, setUseDefault] = useState(s.currencies === null);
  const [currencies, setCurrencies] = useState((s.currencies ?? offeredCurrencies(detail)).join(", "));
  const [main, setMain] = useState(s.mainCurrency ?? "");
  const [rates, setRates] = useState(s.rateOverrides.map((row) => ({ code: row.code, rate: String(row.rate) })));
  return (
    <FormDialog
      title="Money"
      onClose={onClose}
      onSubmit={async () => {
        const list = useDefault ? null : currencies.split(/[\s,]+/).filter(Boolean).map((code) => code.toUpperCase());
        const nextRates = rates.filter((row) => row.code.trim()).map((row) => ({ code: row.code.trim().toUpperCase(), rate: Number(row.rate) }));
        const mainChanged = (main.trim().toUpperCase() || null) !== s.mainCurrency;
        await updateTrip({
          tripId: detail.trip.id,
          ...(currency.trim().toUpperCase() !== detail.trip.currency ? { currency } : {}),
          ...(JSON.stringify(list) !== JSON.stringify(s.currencies) ? { currencies: list } : {}),
          ...(mainChanged ? { mainCurrency: main.trim() || null } : {}),
          ...(JSON.stringify(nextRates) !== JSON.stringify(s.rateOverrides) ? { rateOverrides: nextRates } : {}),
        });
      }}
    >
      <Text label="Trip currency (first stop)" value={currency} onChange={(v) => setCurrency(v.toUpperCase())} maxLength={3} required />
      <Check label="Offer the default currencies (the stops' + ILS)" checked={useDefault} onChange={setUseDefault} />
      {!useDefault && <Text label="Currencies offered for expenses" value={currencies} onChange={setCurrencies} hint="ISO codes separated by commas, 1 to 8." />}
      <Text label="Main currency (settle-up)" value={main} onChange={(v) => setMain(v.toUpperCase())} maxLength={3} hint="Empty = ILS when offered, else the first currency. Changing it clears the manual rates (as in the app)." />
      <Section title="Manual exchange rates (units of the main currency per 1 unit)">
        {rates.length === 0 && <p className="text-xs text-ink-500">None: live market rates are used.</p>}
        {rates.map((row, index) => (
          <div key={index} className="flex items-end gap-2">
            <div className="w-24">
              <Text label="Currency" value={row.code} onChange={(v) => setRates(rates.map((r, i) => (i === index ? { ...r, code: v.toUpperCase() } : r)))} maxLength={3} />
            </div>
            <div className="flex-1">
              <Num label="Rate" value={row.rate} onChange={(v) => setRates(rates.map((r, i) => (i === index ? { ...r, rate: v } : r)))} />
            </div>
            <Button variant="ghost" onClick={() => setRates(rates.filter((_, i) => i !== index))} title="Remove rate">
              <Trash2 size={14} />
            </Button>
          </div>
        ))}
        <Button onClick={() => setRates([...rates, { code: "", rate: "" }])}>
          <Plus size={14} /> Add rate
        </Button>
      </Section>
    </FormDialog>
  );
}

export function TripGroupDialog({ detail, onClose }: { detail: TripDetail } & Close) {
  const updateTrip = useMutation(api.adminTrips.updateTrip);
  const s = detail.settings;
  const initial = {
    groupKind: detail.trip.groupKind,
    groupName: detail.trip.groupName,
    aboutUs: s.aboutUs,
    departureAt: s.departureAt?.slice(0, 16) ?? "",
    departureNote: s.departureNote,
  };
  const [form, setForm] = useState(initial);
  const [hasBase, setHasBase] = useState(s.homeBase !== null);
  const [base, setBase] = useState({ name: s.homeBase?.name ?? "", address: s.homeBase?.address ?? "", lat: numText(s.homeBase?.lat), lng: numText(s.homeBase?.lng) });
  return (
    <FormDialog
      title="Group, home base and departure"
      onClose={onClose}
      onSubmit={async () => {
        const diff = changed(initial, form);
        const nextBase = hasBase ? { name: base.name, address: base.address, lat: numOrNull(base.lat), lng: numOrNull(base.lng) } : null;
        await updateTrip({
          tripId: detail.trip.id,
          ...diff,
          ...(diff.departureAt !== undefined ? { departureAt: diff.departureAt ? `${diff.departureAt}:00` : null } : {}),
          ...(JSON.stringify(nextBase) !== JSON.stringify(s.homeBase) ? { homeBase: nextBase } : {}),
        });
      }}
    >
      <Row>
        <Select label="Group kind" value={form.groupKind} onChange={(v) => setForm({ ...form, groupKind: v })} options={opts(GROUP_KINDS)} />
        <Text label="Group name" value={form.groupName} onChange={(v) => setForm({ ...form, groupName: v })} maxLength={40} />
      </Row>
      <Area label="About us (what the AI knows about the group)" value={form.aboutUs} onChange={(v) => setForm({ ...form, aboutUs: v })} maxLength={4000} rows={5} />
      <Section title="Home base">
        <Check label="The trip has a home base" checked={hasBase} onChange={setHasBase} />
        {hasBase && (
          <>
            <Row>
              <Text label="Name" value={base.name} onChange={(v) => setBase({ ...base, name: v })} required maxLength={120} />
              <Text label="Address" value={base.address} onChange={(v) => setBase({ ...base, address: v })} maxLength={240} />
            </Row>
            <Row>
              <Num label="Latitude" value={base.lat} onChange={(v) => setBase({ ...base, lat: v })} />
              <Num label="Longitude" value={base.lng} onChange={(v) => setBase({ ...base, lng: v })} />
            </Row>
          </>
        )}
      </Section>
      <Section title="Departure">
        <Row>
          <Text label="Leaves at (local time)" type="datetime-local" value={form.departureAt} onChange={(v) => setForm({ ...form, departureAt: v })} hint="Empty = 08:00 on the start date." />
          <Text label="Note" value={form.departureNote} onChange={(v) => setForm({ ...form, departureNote: v })} maxLength={120} />
        </Row>
      </Section>
    </FormDialog>
  );
}

export function TripAiDialog({ detail, onClose }: { detail: TripDetail } & Close) {
  const updateTrip = useMutation(api.adminTrips.updateTrip);
  const ai = detail.settings.ai;
  const KEEP = "__keep__";
  const initial = { name: ai.name, emoji: ai.emoji, preset: ai.preset, rules: ai.rules, customRules: ai.customRules, customPrompt: ai.customPrompt };
  const [form, setForm] = useState(initial);
  const [avatar, setAvatar] = useState<string>(ai.avatarUrl ? KEEP : (ai.avatarBot ?? ""));
  const initialAvatar = ai.avatarUrl ? KEEP : (ai.avatarBot ?? "");
  const knownRules = new Set(AI_RULES.map((rule) => rule.id));
  return (
    <FormDialog
      wide
      title="AI guide"
      onClose={onClose}
      onSubmit={async () => {
        const diff = changed(initial, form);
        const avatarChanged = avatar !== initialAvatar && avatar !== KEEP;
        if (!Object.keys(diff).length && !avatarChanged) return;
        await updateTrip({ tripId: detail.trip.id, ai: { ...diff, ...(avatarChanged ? { avatarBot: avatar || null } : {}) } });
      }}
    >
      <Row cols={3}>
        <Text label="Name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} required maxLength={30} />
        <Select label="Persona preset" value={form.preset} onChange={(v) => setForm({ ...form, preset: v })} options={opts(PRESETS)} />
        <Select
          label="Avatar"
          value={avatar}
          onChange={setAvatar}
          options={[...(ai.avatarUrl ? [{ value: KEEP, label: "Uploaded image (keep)" }] : []), { value: "", label: "None (persona glyph)" }, ...BOT_AVATARS.map((id) => ({ value: id, label: `Robot: ${id}` }))]}
        />
      </Row>
      <div className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {avatar === KEEP && ai.avatarUrl ? <img src={ai.avatarUrl} alt="" className="h-10 w-10 rounded-full border border-cream-200 object-cover" /> : avatar ? <img src={`/avatars/${avatar}.webp`} alt="" className="h-10 w-10 rounded-full border border-cream-200" /> : null}
        <div className="flex-1">
          <GlyphPick label="Glyph" value={form.emoji} onChange={(v) => setForm({ ...form, emoji: v })} keys={Object.keys(PERSONA_GLYPHS)} />
        </div>
      </div>
      <MultiPick
        label="Rules"
        value={form.rules}
        onChange={(v) => setForm({ ...form, rules: v })}
        options={[...AI_RULES.map((rule) => ({ value: rule.id, label: rule.id })), ...form.rules.filter((id) => !knownRules.has(id)).map((id) => ({ value: id, label: `${id} (custom)` }))]}
        hint="Up to 12."
      />
      <Area label="Custom rules" value={form.customRules} onChange={(v) => setForm({ ...form, customRules: v })} maxLength={1500} />
      <Area label="Custom system prompt" value={form.customPrompt} onChange={(v) => setForm({ ...form, customPrompt: v })} rows={6} maxLength={8000} hint="When set, replaces the preset persona entirely (used by migrated trips). Empty = use the preset." />
    </FormDialog>
  );
}

// ─── families and people ───────────────────────────────────────────

function ColorPick({ value, onChange }: { value: string; onChange: (value: (typeof FAMILY_COLORS)[number]) => void }) {
  return (
    <div>
      <span className="mb-1 block text-xs font-medium text-ink-500">Color</span>
      <div className="flex gap-2" role="radiogroup" aria-label="Color">
        {FAMILY_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={value === color}
            aria-label={color}
            title={color}
            onClick={() => onChange(color)}
            className={`h-8 w-8 rounded-full border-2 ${value === color ? "border-ink-900" : "border-transparent"}`}
            style={{ background: familyHex(color) }}
          />
        ))}
      </div>
    </div>
  );
}

export function FamilyDialog({ tripId, family, onClose }: { tripId: Id<"trips">; family?: Family } & Close) {
  const createFamily = useMutation(api.adminEdit.createFamily);
  const updateFamily = useMutation(api.adminEdit.updateFamily);
  const [name, setName] = useState(family?.name ?? "");
  const [color, setColor] = useState<(typeof FAMILY_COLORS)[number]>((FAMILY_COLORS as readonly string[]).includes(family?.color ?? "") ? (family!.color as (typeof FAMILY_COLORS)[number]) : FAMILY_COLORS[0]);
  const [people, setPeople] = useState("");
  return (
    <FormDialog
      title={family ? `Edit ${family.name}` : "Add family"}
      onClose={onClose}
      submitLabel={family ? "Save" : "Add family"}
      onSubmit={async () => {
        if (family) {
          await updateFamily({ familyId: family.id, ...(name !== family.name ? { name } : {}), ...(color !== family.color ? { color } : {}) });
        } else {
          const members = people.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => ({ name: line }));
          await createFamily({ tripId, name, color, members });
        }
      }}
    >
      <Text label="Name" value={name} onChange={setName} required maxLength={40} />
      <ColorPick value={color} onChange={setColor} />
      {!family && <Area label="People (one name per line, optional)" value={people} onChange={setPeople} rows={4} hint="Kids and ages can be set per person afterwards." />}
    </FormDialog>
  );
}

export function DeleteFamilyDialog({ family, families, members, onClose }: { family: Family; families: Family[]; members: Member[] } & Close) {
  const deleteFamily = useMutation(api.adminEdit.deleteFamily);
  const others = families.filter((row) => row.id !== family.id);
  const seats = members.filter((member) => member.familyId === family.id).length;
  const needsMove = family.members.length > 0 || seats > 0;
  const [moveTo, setMoveTo] = useState<string>(needsMove ? (others[0]?.id ?? "") : "");
  return (
    <FormDialog
      title={`Delete ${family.name}?`}
      onClose={onClose}
      submitLabel="Delete family"
      onSubmit={() => deleteFamily({ familyId: family.id, ...(moveTo ? { moveTo: moveTo as Id<"families"> } : {}) })}
    >
      <p className="text-[13px] text-ink-700">
        {family.members.length} people on the roster, {seats} app seats.
      </p>
      <Select
        label="Move everything to"
        value={moveTo}
        onChange={setMoveTo}
        options={[...(needsMove ? [] : [{ value: "", label: "Nothing to move (just delete)" }]), ...others.map((row) => ({ value: row.id as string, label: row.name }))]}
        hint="Roster people, app seats, invite links, expenses (payer, split, per-person counts) and event audiences move to this family. Required when the family has people or expenses."
      />
      {needsMove && !others.length && <Notice tone="red">This is the only family: add another family first, or remove its people.</Notice>}
    </FormDialog>
  );
}

export function PersonDialog({ family, person, families, onClose }: { family: Family; person?: Person; families: Family[] } & Close) {
  const add = useMutation(api.adminEdit.addFamilyMember);
  const update = useMutation(api.adminEdit.updateFamilyMember);
  const move = useMutation(api.adminEdit.moveFamilyMember);
  const [name, setName] = useState(person?.name ?? "");
  const [kid, setKid] = useState(person?.kid ?? false);
  const [age, setAge] = useState(numText(person?.age));
  const [familyId, setFamilyId] = useState<string>(family.id);
  return (
    <FormDialog
      title={person ? `Edit ${person.name}` : `Add a person to ${family.name}`}
      subtitle={person?.linkedMembershipId ? "Linked to an app seat: the new name shows there too." : undefined}
      onClose={onClose}
      onSubmit={async () => {
        const nextAge = numOrNull(age);
        if (!person) return add({ familyId: family.id, name, kid, age: nextAge });
        await update({
          familyId: family.id,
          key: person.key,
          ...(name.trim() !== person.name ? { name } : {}),
          ...(kid !== person.kid ? { kid } : {}),
          ...(nextAge !== person.age ? { age: nextAge } : {}),
        });
        if (familyId !== family.id) await move({ familyId: family.id, key: person.key, toFamilyId: familyId as Id<"families"> });
      }}
    >
      <Text label="Name" value={name} onChange={setName} required maxLength={30} />
      <Row>
        <Check label="Kid" checked={kid} onChange={setKid} />
        <Num label="Age" value={age} onChange={setAge} step="1" min={0} max={120} />
      </Row>
      {person && <Select label="Family" value={familyId} onChange={setFamilyId} options={families.map((row) => ({ value: row.id as string, label: row.name }))} hint="Moving the person takes their app seat along." />}
    </FormDialog>
  );
}

export function MemberDialog({ detail, member, onClose }: { detail: TripDetail; member: Member } & Close) {
  const update = useMutation(api.adminEdit.updateMember);
  const [displayName, setDisplayName] = useState(member.displayName);
  const [role, setRole] = useState(member.role);
  const [familyId, setFamilyId] = useState<string>(member.familyId ?? "");
  const [memberKey, setMemberKey] = useState<string>(member.memberKey ?? "");
  const family = detail.families.find((row) => row.id === familyId);
  const takenBy = (key: string) => detail.members.find((other) => other.membershipId !== member.membershipId && other.familyId === familyId && other.memberKey === key);
  return (
    <FormDialog
      title={`Edit ${member.displayName || member.accountName || "member"}`}
      subtitle={
        <>
          {member.email ?? "no email"} {member.guest && <Badge>guest device</Badge>}
        </>
      }
      onClose={onClose}
      onSubmit={async () => {
        const seatChanged = (familyId || null) !== member.familyId || (memberKey || null) !== member.memberKey;
        const linkedRoster = family?.members.find((row) => row.key === memberKey);
        // Linking takes the roster name unless the name was edited here too
        const nameEdited = displayName.trim() !== member.displayName && !(seatChanged && linkedRoster && displayName.trim() === linkedRoster.name);
        await update({
          membershipId: member.membershipId,
          ...(role !== member.role && member.role !== "owner" ? { role: role as "admin" | "member" | "kid" } : {}),
          ...(seatChanged ? { familyId: (familyId || null) as Id<"families"> | null, memberKey: memberKey || null } : {}),
          ...(nameEdited ? { displayName } : {}),
        });
      }}
    >
      <Text label="Display name in this trip" value={displayName} onChange={setDisplayName} required maxLength={60} hint={memberKey ? "Linked to a roster person: renaming changes the roster name too." : undefined} />
      {member.role === "owner" ? (
        <p className="text-[13px] text-ink-700">
          Role: <Badge tone="blue">owner</Badge> <span className="text-xs text-ink-500">(use Make owner on another member to transfer)</span>
        </p>
      ) : (
        <Select label="Role" value={role} onChange={setRole} options={opts(["admin", "member", "kid"] as const)} hint="admin = organizer. kid = limited (no imports, the AI can't change the schedule for them)." />
      )}
      <Row>
        <Select
          label="Family"
          value={familyId}
          onChange={(v) => {
            setFamilyId(v);
            setMemberKey("");
          }}
          options={[{ value: "", label: "No family" }, ...detail.families.map((row) => ({ value: row.id as string, label: row.name }))]}
        />
        <Select
          label="Is roster person"
          value={memberKey}
          onChange={(key) => {
            setMemberKey(key);
            const person = family?.members.find((row) => row.key === key);
            if (person) setDisplayName(person.name);
          }}
          options={[
            { value: "", label: "Not linked" },
            ...(family?.members ?? []).map((row) => {
              const other = takenBy(row.key);
              return { value: row.key, label: `${row.name}${other ? ` (taken by ${other.displayName})` : ""}` };
            }),
          ]}
        />
      </Row>
      <p className="text-xs text-ink-500">Guest flag: {member.guest ? "yes (anonymous device; cannot own the trip or hold private files)" : "no"} (read-only).</p>
    </FormDialog>
  );
}

const DAY = 86_400_000;
const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function InviteDialog({ detail, invite, onClose }: { detail: TripDetail; invite?: Invite } & Close) {
  const create = useMutation(api.adminEdit.createTripInvite);
  const update = useMutation(api.adminEdit.updateInvite);
  const [role, setRole] = useState<"admin" | "member" | "kid">(invite?.role ?? "member");
  const [familyId, setFamilyId] = useState<string>(invite?.familyId ?? "");
  const [expires, setExpires] = useState(() => dateOf(invite?.expiresAt ?? Date.now() + 30 * DAY));
  const [maxUses, setMaxUses] = useState(String(invite?.maxUses ?? 40));
  const [revoked, setRevoked] = useState(invite?.revoked ?? false);
  return (
    <FormDialog
      title={invite ? `Invite link ${invite.code}` : "New invite link"}
      subtitle={invite ? `Used ${invite.uses} of ${invite.maxUses} times` : "Created in the trip owner's name."}
      onClose={onClose}
      submitLabel={invite ? "Save" : "Create link"}
      onSubmit={async () => {
        const expiresAt = Date.parse(`${expires}T23:59:00Z`);
        if (!invite) {
          return create({ tripId: detail.trip.id, role, familyId: (familyId || null) as Id<"families"> | null, days: Math.max(1, Math.ceil((expiresAt - Date.now()) / DAY)), maxUses: Number(maxUses) });
        }
        await update({
          inviteId: invite.id,
          ...(role !== invite.role ? { role } : {}),
          ...((familyId || null) !== invite.familyId ? { familyId: (familyId || null) as Id<"families"> | null } : {}),
          ...(expires !== dateOf(invite.expiresAt) ? { expiresAt } : {}),
          ...(Number(maxUses) !== invite.maxUses ? { maxUses: Number(maxUses) } : {}),
          ...(revoked !== invite.revoked ? { revoked } : {}),
        });
      }}
    >
      <Row>
        <Select label="Joins as" value={role} onChange={setRole} options={opts(["member", "admin", "kid"] as const)} hint={role === "kid" ? "Kid-device links are limited to 3 uses." : undefined} />
        <Select label="Family" value={familyId} onChange={setFamilyId} options={[{ value: "", label: "Any (joiner picks)" }, ...detail.families.map((row) => ({ value: row.id as string, label: row.name }))]} />
      </Row>
      <Row>
        <Text label="Expires on" type="date" value={expires} onChange={setExpires} required hint="At most 90 days from today." />
        <Num label="Max uses" value={maxUses} onChange={setMaxUses} step="1" min={1} max={100} />
      </Row>
      {invite && <Check label="Revoked (the link stops working)" checked={revoked} onChange={setRevoked} />}
    </FormDialog>
  );
}

// ─── events ────────────────────────────────────────────────────────

type Audience = EventRow["audience"];

function AudiencePick({ detail, value, onChange }: { detail: TripDetail; value: Audience; onChange: (value: Audience) => void }) {
  const roster = detail.families.flatMap((family) => family.members.map((member) => ({ value: member.key, label: `${member.name} · ${family.name}` })));
  return (
    <Section title="Who's in it">
      <div className="flex gap-4 text-[13px]" role="radiogroup">
        {(["all", "families", "members"] as const).map((type) => (
          <label key={type} className="flex items-center gap-1.5">
            <input
              type="radio"
              checked={value.type === type}
              onChange={() => onChange(type === "all" ? { type } : type === "families" ? { type, familyIds: [] } : { type, memberIds: [] })}
            />
            {type === "all" ? "Everyone" : type === "families" ? "Some families" : "Some people"}
          </label>
        ))}
      </div>
      {value.type === "families" && (
        <MultiPick
          label="Families"
          value={value.familyIds as string[]}
          onChange={(ids) => onChange({ type: "families", familyIds: ids as Id<"families">[] })}
          options={detail.families.map((family) => ({ value: family.id as string, label: family.name }))}
        />
      )}
      {value.type === "members" && <MultiPick label="People" value={value.memberIds} onChange={(ids) => onChange({ type: "members", memberIds: ids })} options={roster} />}
    </Section>
  );
}

export function EventDialog({ detail, places, event, onClose }: { detail: TripDetail; places: PlaceRow[]; event?: EventRow } & Close) {
  const create = useMutation(api.adminEdit.createEvent);
  const update = useMutation(api.adminTrips.updateEvent);
  const initial = {
    title: event?.title ?? "",
    emoji: event?.emoji ?? "",
    day: event?.day ?? detail.trip.startDate,
    startTime: event?.startTime ?? "10:00",
    durationMin: numText(event?.durationMin),
    placeId: (event?.placeId ?? "") as string,
    notes: event?.notes ?? "",
    audience: (event?.audience ?? { type: "all" }) as Audience,
  };
  const [form, setForm] = useState(initial);
  const [notify, setNotify] = useState(false);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [key]: value }));
  const outside = form.day < detail.trip.startDate || form.day > detail.trip.endDate;
  return (
    <FormDialog
      wide
      title={event ? "Edit event" : "Add event"}
      onClose={onClose}
      submitLabel={event ? "Save" : "Add event"}
      footer="A reminder is (re)scheduled 45 minutes before the start."
      onSubmit={async () => {
        const durationMin = numOrNull(form.durationMin);
        const placeId = (form.placeId || null) as Id<"places"> | null;
        if (!event) {
          return create({
            tripId: detail.trip.id,
            notify,
            input: {
              title: form.title,
              ...(form.emoji ? { emoji: form.emoji } : {}),
              day: form.day,
              startTime: form.startTime,
              durationMin,
              placeId,
              participants: form.audience,
              ...(form.notes.trim() ? { notes: form.notes } : {}),
            },
          });
        }
        const diff = changed(initial, form);
        if (!Object.keys(diff).length) return;
        await update({
          eventId: event.id,
          ...(diff.title !== undefined ? { title: diff.title } : {}),
          ...(diff.emoji !== undefined ? { emoji: diff.emoji } : {}),
          ...(diff.day !== undefined ? { day: diff.day } : {}),
          ...(diff.startTime !== undefined ? { startTime: diff.startTime } : {}),
          ...(diff.durationMin !== undefined ? { durationMin } : {}),
          ...(diff.placeId !== undefined ? { placeId } : {}),
          ...(diff.notes !== undefined ? { notes: diff.notes } : {}),
          ...(diff.audience !== undefined ? { participants: diff.audience } : {}),
        });
      }}
    >
      <Text label="Title" value={form.title} onChange={(v) => set("title", v)} required maxLength={200} />
      <GlyphPick label="Icon" value={form.emoji} onChange={(v) => set("emoji", v)} keys={EVENT_GLYPHS} allowNone />
      <Row cols={3}>
        <Text label="Day" type="date" value={form.day} onChange={(v) => set("day", v)} required hint={outside ? "Outside the trip dates." : undefined} />
        <Text label="Start time" type="time" value={form.startTime} onChange={(v) => set("startTime", v)} required />
        <Num label="Duration (min)" value={form.durationMin} onChange={(v) => set("durationMin", v)} step="1" min={1} />
      </Row>
      <Select
        label="Place"
        value={form.placeId}
        onChange={(v) => set("placeId", v)}
        options={[{ value: "", label: "No place" }, ...[...places].sort((a, b) => a.name.localeCompare(b.name)).map((place) => ({ value: place.id as string, label: `${place.name} (${place.category})` }))]}
      />
      <AudiencePick detail={detail} value={form.audience} onChange={(v) => set("audience", v)} />
      <Area label="Notes" value={form.notes} onChange={(v) => set("notes", v)} rows={3} maxLength={2000} />
      {!event && <Check label="Send the group a push about the new event" checked={notify} onChange={setNotify} hint="Off by default: the event just appears." />}
    </FormDialog>
  );
}

// ─── places ────────────────────────────────────────────────────────

const PLACE_TEXTS = [
  ["summary", "Summary"],
  ["openingHours", "Opening hours"],
  ["priceNotes", "Prices"],
  ["tips", "Tips"],
  ["reviewsSummary", "Reviews summary"],
  ["popularDishes", "Popular dishes"],
] as const;
const PLACE_URLS = [
  ["website", "Website"],
  ["bookingUrl", "Booking link"],
  ["imageUrl", "Photo URL"],
  ["sourceUrl", "Source link"],
] as const;

export function PlaceDialog({ tripId, place, onClose, onNotice }: { tripId: Id<"trips">; place?: PlaceRow; onNotice: (text: string) => void } & Close) {
  const create = useMutation(api.adminEdit.createPlace);
  const update = useMutation(api.adminTrips.updatePlace);
  const locate = useAction(api.adminEdit.locatePlace);
  const initial = {
    name: place?.name ?? "",
    category: (place?.category ?? "attraction") as (typeof PLACE_CATEGORIES)[number],
    area: place?.area ?? "",
    address: place?.address ?? "",
    lat: numText(place?.lat),
    lng: numText(place?.lng),
    website: place?.website ?? "",
    bookingUrl: place?.bookingUrl ?? "",
    imageUrl: place?.imageUrl ?? "",
    sourceUrl: place?.sourceUrl ?? "",
    summary: place?.summary ?? "",
    openingHours: place?.openingHours ?? "",
    priceNotes: place?.priceNotes ?? "",
    tips: place?.tips ?? "",
    reviewsSummary: place?.reviewsSummary ?? "",
    popularDishes: place?.popularDishes ?? "",
    recommendedDurationMin: numText(place?.recommendedDurationMin),
    favorite: place?.favorite ?? false,
    stayFrom: place?.stayFrom ?? "",
    stayTo: place?.stayTo ?? "",
  };
  const [form, setForm] = useState(initial);
  const [findPin, setFindPin] = useState(true);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [key]: value }));
  const pinEdited = form.lat !== initial.lat || form.lng !== initial.lng;
  const textMoved = form.name !== initial.name || form.address !== initial.address;
  const offerPin = !pinEdited && (place ? textMoved : !form.lat && !form.lng);

  async function lookup(placeId: Id<"places">) {
    const { found } = await locate({ placeId });
    onNotice(found ? "Place saved and its map pin was updated from Google Maps." : "Place saved. Google Maps found no match nearby, so the pin was not changed.");
  }

  return (
    <FormDialog
      wide
      title={place ? `Edit ${place.name}` : "Add place"}
      onClose={onClose}
      submitLabel={place ? "Save" : "Add place"}
      onSubmit={async () => {
        const numbers = { lat: numOrNull(form.lat), lng: numOrNull(form.lng), recommendedDurationMin: numOrNull(form.recommendedDurationMin) };
        if (!place) {
          const { favorite, stayFrom, stayTo, lat, lng, recommendedDurationMin, ...texts } = form;
          void [lat, lng, recommendedDurationMin];
          const input = Object.fromEntries(Object.entries(texts).filter(([, value]) => value !== "")) as typeof texts;
          const result = await create({
            tripId,
            input: { ...input, name: form.name, category: form.category, lat: numbers.lat, lng: numbers.lng, recommendedDurationMin: numbers.recommendedDurationMin },
            favorite,
            ...(stayFrom ? { stayFrom } : {}),
            ...(stayTo ? { stayTo } : {}),
          });
          if (result.existed) {
            onNotice(`A place with this name already exists in the trip; nothing was added.`);
            return;
          }
          if (offerPin && findPin) void lookup(result.id);
          else onNotice("Place added.");
          return;
        }
        const diff = changed(initial, form);
        if (!Object.keys(diff).length) return;
        const { lat, lng, recommendedDurationMin, ...rest } = diff;
        await update({
          placeId: place.id,
          ...rest,
          ...(lat !== undefined ? { lat: numbers.lat } : {}),
          ...(lng !== undefined ? { lng: numbers.lng } : {}),
          ...(recommendedDurationMin !== undefined ? { recommendedDurationMin: numbers.recommendedDurationMin } : {}),
        });
        if (offerPin && findPin) void lookup(place.id);
      }}
    >
      <Row>
        <Text label="Name" value={form.name} onChange={(v) => set("name", v)} required maxLength={200} />
        <Select label="Category" value={form.category} onChange={(v) => set("category", v)} options={opts(PLACE_CATEGORIES)} />
      </Row>
      <Row>
        <Text label="Area" value={form.area} onChange={(v) => set("area", v)} maxLength={120} />
        <Text label="Address" value={form.address} onChange={(v) => set("address", v)} maxLength={300} />
      </Row>
      <Row cols={3}>
        <Num label="Latitude" value={form.lat} onChange={(v) => set("lat", v)} />
        <Num label="Longitude" value={form.lng} onChange={(v) => set("lng", v)} />
        <div className="flex items-end pb-1">
          {place && (
            <Button
              onClick={() => {
                void lookup(place.id);
                onClose();
              }}
            >
              Find pin from name/address
            </Button>
          )}
        </div>
      </Row>
      {offerPin && <Check label="Look up the map pin on Google Maps after saving" checked={findPin} onChange={setFindPin} hint="Like the app after a place edit. The pin is only moved to a match near the trip." />}
      <Row>
        <Check label="Favorite" checked={form.favorite} onChange={(v) => set("favorite", v)} />
        <Num label="Recommended visit (min)" value={form.recommendedDurationMin} onChange={(v) => set("recommendedDurationMin", v)} step="1" min={1} />
      </Row>
      <Section title="Stay (accommodation)">
        <Row>
          <Text label="Check-in" type="date" value={form.stayFrom} onChange={(v) => set("stayFrom", v)} />
          <Text label="Check-out" type="date" value={form.stayTo} onChange={(v) => set("stayTo", v)} />
        </Row>
      </Section>
      <Section title="Links">
        <Row>
          {PLACE_URLS.map(([key, label]) => (
            <Text key={key} label={label} type="url" value={form[key]} onChange={(v) => set(key, v)} />
          ))}
        </Row>
      </Section>
      <Section title="Details">
        {PLACE_TEXTS.map(([key, label]) => (
          <Area key={key} label={label} value={form[key]} onChange={(v) => set(key, v)} rows={key === "summary" ? 3 : 2} />
        ))}
      </Section>
    </FormDialog>
  );
}

// ─── expenses ──────────────────────────────────────────────────────

export function ExpenseDialog({ detail, expense, onClose }: { detail: TripDetail; expense?: ExpenseRow } & Close) {
  const create = useMutation(api.adminEdit.createExpense);
  const update = useMutation(api.adminTrips.updateExpense);
  const families = detail.families;
  const first = (families[0]?.id ?? "") as string;
  const [kind, setKind] = useState<"expense" | "settlement">(expense?.kind === "settlement" ? "settlement" : "expense");
  const [description, setDescription] = useState(expense?.description ?? "");
  const [amount, setAmount] = useState(numText(expense?.amount));
  const [currency, setCurrency] = useState(expense?.currency ?? offeredCurrencies(detail)[0] ?? detail.trip.currency);
  const [date, setDate] = useState(expense?.date ?? detail.trip.startDate);
  const [payer, setPayer] = useState<string>(expense?.payerFamilyId ?? first);
  const [everyone, setEveryone] = useState(expense ? expense.participantFamilyIds === null : true);
  const [split, setSplit] = useState<string[]>((expense?.participantFamilyIds as string[] | null) ?? []);
  const [perPerson, setPerPerson] = useState(Boolean(expense?.participantCounts));
  const [counts, setCounts] = useState<Record<string, string>>(
    Object.fromEntries(families.map((family) => [family.id, String(expense?.participantCounts?.[family.id] ?? Math.max(1, family.members.length))]))
  );
  const [to, setTo] = useState<string>((expense?.kind === "settlement" ? expense.participantFamilyIds?.[0] : families.find((family) => family.id !== payer)?.id) ?? "");
  const currencies = offeredCurrencies(detail, expense?.currency);
  if (!families.length) {
    return (
      <FormDialog title="Add expense" onClose={onClose} onSubmit={async () => undefined}>
        <Notice tone="amber">The trip has no families yet: expenses are paid by and split between families. Add a family first.</Notice>
      </FormDialog>
    );
  }
  return (
    <FormDialog
      title={expense ? "Edit expense" : "Add expense"}
      onClose={onClose}
      submitLabel={expense ? "Save" : "Add"}
      footer="Balances are recalculated for everyone right away."
      onSubmit={async () => {
        const participantFamilyIds = (kind === "settlement" ? [to] : everyone ? null : split) as Id<"families">[] | null;
        const participantCounts =
          kind === "expense" && !everyone && perPerson ? Object.fromEntries(split.map((id) => [id, Math.max(1, Math.round(Number(counts[id]) || 1))])) : undefined;
        const value = {
          kind,
          payerFamilyId: payer as Id<"families">,
          description: kind === "settlement" ? "settlement" : description,
          amount: Number(amount),
          currency,
          date,
          participantFamilyIds,
        };
        if (!expense) return create({ tripId: detail.trip.id, ...value, ...(participantCounts ? { participantCounts } : {}) });
        await update({ expenseId: expense.id, ...value, participantCounts: participantCounts ?? null });
      }}
    >
      <Select label="Type" value={kind} onChange={setKind} options={[{ value: "expense", label: "Expense" }, { value: "settlement", label: "Repayment (one family paid another back)" }]} />
      {kind === "expense" && <Text label="Description" value={description} onChange={setDescription} required maxLength={200} />}
      <Row cols={3}>
        <Num label="Amount" value={amount} onChange={setAmount} min={0} />
        <Select label="Currency" value={currency} onChange={setCurrency} options={currencies.map((code) => ({ value: code, label: code }))} />
        <Text label="Date" type="date" value={date} onChange={setDate} required />
      </Row>
      <Row>
        <Select label={kind === "settlement" ? "From (paid)" : "Paid by"} value={payer} onChange={setPayer} options={families.map((family) => ({ value: family.id as string, label: family.name }))} />
        {kind === "settlement" && <Select label="To (received)" value={to} onChange={setTo} options={families.filter((family) => family.id !== payer).map((family) => ({ value: family.id as string, label: family.name }))} />}
      </Row>
      {kind === "expense" && (
        <Section title="Split">
          <Check label="Between every family (equally per family)" checked={everyone} onChange={setEveryone} />
          {!everyone && (
            <>
              <MultiPick label="Families" value={split} onChange={setSplit} options={families.map((family) => ({ value: family.id as string, label: family.name }))} />
              <Check label="Split by number of people" checked={perPerson} onChange={setPerPerson} />
              {perPerson && (
                <Row cols={3}>
                  {split.map((id) => (
                    <Num key={id} label={`${families.find((family) => family.id === id)?.name ?? "?"}: people`} value={counts[id] ?? "1"} onChange={(v) => setCounts({ ...counts, [id]: v })} step="1" min={1} />
                  ))}
                </Row>
              )}
            </>
          )}
        </Section>
      )}
    </FormDialog>
  );
}

// ─── polls ─────────────────────────────────────────────────────────

export function PollDialog({ tripId, poll, places, onClose }: { tripId: Id<"trips">; poll?: PollRow; places: PlaceRow[] } & Close) {
  const create = useMutation(api.adminEdit.createPoll);
  const update = useMutation(api.adminTrips.updatePoll);
  const [question, setQuestion] = useState(poll?.question ?? "");
  const [options, setOptions] = useState<{ id?: string; label: string; placeId: string; votes: number; voters: string[] }[]>(
    poll?.options.map((option) => ({ id: option.id, label: option.label, placeId: option.placeId ?? "", votes: option.votes, voters: option.voters })) ?? [
      { label: "", placeId: "", votes: 0, voters: [] },
      { label: "", placeId: "", votes: 0, voters: [] },
    ]
  );
  const [closed, setClosed] = useState(poll?.closed ?? false);
  const [pinned, setPinned] = useState(poll?.pinned ?? false);
  const [notify, setNotify] = useState(false);
  const lostVotes = poll ? poll.options.filter((old) => !options.some((option) => option.id === old.id)).reduce((sum, old) => sum + old.votes, 0) : 0;
  const placeOptions = [{ value: "", label: "No place" }, ...[...places].sort((a, b) => a.name.localeCompare(b.name)).map((place) => ({ value: place.id as string, label: place.name }))];
  return (
    <FormDialog
      wide
      title={poll ? "Edit poll" : "New poll"}
      onClose={onClose}
      submitLabel={poll ? "Save" : "Create poll"}
      onSubmit={async () => {
        const list = options.filter((option) => option.label.trim()).map((option) => ({ ...(option.id ? { id: option.id } : {}), label: option.label, placeId: (option.placeId || null) as Id<"places"> | null }));
        if (!poll) return create({ tripId, question, options: list.map(({ label, placeId }) => ({ label, placeId })), pinned, closed, notify });
        const optionsChanged = JSON.stringify(list) !== JSON.stringify(poll.options.map((option) => ({ id: option.id, label: option.label, placeId: option.placeId })));
        await update({
          pollId: poll.id,
          ...(question !== poll.question ? { question } : {}),
          ...(closed !== poll.closed ? { closed } : {}),
          ...(pinned !== poll.pinned ? { pinned } : {}),
          ...(optionsChanged ? { options: list } : {}),
        });
      }}
    >
      <Text label="Question" value={question} onChange={setQuestion} required maxLength={300} />
      <Section title="Options">
        {options.map((option, index) => (
          <div key={option.id ?? `new-${index}`} className="flex items-end gap-2">
            <div className="flex-1">
              <Text label={`Option ${index + 1}`} value={option.label} onChange={(v) => setOptions(options.map((o, i) => (i === index ? { ...o, label: v } : o)))} maxLength={200} />
            </div>
            <div className="w-48">
              <Select label="Linked place" value={option.placeId} onChange={(v) => setOptions(options.map((o, i) => (i === index ? { ...o, placeId: v } : o)))} options={placeOptions} />
            </div>
            <span className="w-28 pb-2 text-xs text-ink-500" title={option.voters.join(", ")}>
              {option.votes} vote{option.votes === 1 ? "" : "s"}
              {option.voters.length ? `: ${option.voters.join(", ")}` : ""}
            </span>
            <Button variant="ghost" onClick={() => setOptions(options.filter((_, i) => i !== index))} title="Remove option" disabled={options.length === 1}>
              <Trash2 size={14} />
            </Button>
          </div>
        ))}
        <Button onClick={() => setOptions([...options, { label: "", placeId: "", votes: 0, voters: [] }])}>
          <Plus size={14} /> Add option
        </Button>
        {lostVotes > 0 && <Notice tone="amber">Removing options deletes their {lostVotes} vote(s).</Notice>}
      </Section>
      <Row>
        <Check label="Closed (no more voting)" checked={closed} onChange={setClosed} />
        <Check label="Pinned (the group's ideas poll)" checked={pinned} onChange={setPinned} hint="Only one poll is pinned: pinning this unpins the other." />
      </Row>
      {!poll && <Check label="Send the group a push about the new poll" checked={notify} onChange={setNotify} />}
    </FormDialog>
  );
}

// ─── documents ─────────────────────────────────────────────────────

export function DocumentDialog({ doc, onClose }: { doc: DocumentRow } & Close) {
  const update = useMutation(api.adminTrips.updateDocument);
  const [name, setName] = useState(doc.name);
  const [visibility, setVisibility] = useState(doc.visibility);
  return (
    <FormDialog
      title="Edit document"
      subtitle={`Uploaded by ${doc.ownerName}`}
      onClose={onClose}
      onSubmit={() => update({ documentId: doc.id, ...(name !== doc.name ? { name } : {}), ...(visibility !== doc.visibility ? { visibility } : {}) })}
    >
      <Text label="Name" value={name} onChange={setName} required maxLength={200} />
      <Select label="Visibility" value={visibility} onChange={setVisibility} options={[{ value: "shared", label: "Shared with the whole trip" }, { value: "private", label: `Private to ${doc.ownerName}` }]} />
      {doc.visibility === "private" && visibility === "shared" && <Notice tone="amber">This exposes {doc.ownerName}&apos;s private file to everyone in the trip. The change is recorded in the audit log.</Notice>}
    </FormDialog>
  );
}

/** A compact "Add …" button for card headers. */
export function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="primary" onClick={onClick}>
      <Plus size={14} /> {label}
    </Button>
  );
}

