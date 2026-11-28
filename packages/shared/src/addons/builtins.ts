import type { LayoutIconName } from "../layout/icons";
import type { BuiltinPage, Label, Visibility } from "../layout/types";
import type { BuiltinEntry, BuiltinId, BuiltinPart, BuiltinRowId } from "./types";

const L = (en: string, he: string, ar: string, es: string): Label => ({ en, he, ar, es });

/** The standard parts every trip has. Each can be switched off (its data stays) or renamed per trip. */
export const BUILTIN_PARTS: BuiltinPart[] = [
  { id: "guide", name: "AI guide", icon: "sparkles", description: "The trip's AI assistant", feature: "guide", tab: { default: "tab" } },
  { id: "schedule", name: "Schedule", icon: "calendar", description: "Days, events and reminders", tab: { default: "tab" }, row: "schedule" },
  { id: "places", name: "Places", icon: "pin", description: "Saved places and the map", tab: { default: "tab" }, row: "places" },
  { id: "polls", name: "Polls", icon: "vote", description: "Group votes", feature: "polls", row: "polls" },
  { id: "expenses", name: "Expenses", icon: "wallet", description: "Shared costs and settle-up", feature: "expenses", row: "expenses" },
  { id: "documents", name: "Documents", icon: "ticket", description: "Tickets and files", feature: "documents", row: "documents" },
  { id: "families", name: "Families", icon: "users", description: "Families and their people", feature: "families", row: "families" },
  { id: "liveLocation", name: "Live location", icon: "compass", description: "Members share where they are", feature: "liveLocation" },
];

export const builtinPart = (id: BuiltinId): BuiltinPart => BUILTIN_PARTS.find((part) => part.id === id)!;

/** Rows of a custom More menu for built-in pages (the text the app shows when the menu is not the default one). */
export const BUILTIN_ROWS: Record<BuiltinRowId, { icon: LayoutIconName; label: Label; page: BuiltinPage; visibleTo?: Visibility }> = {
  schedule: { icon: "calendar", label: L("Schedule", "לו״ז", "البرنامج", "Agenda"), page: "schedule" },
  places: { icon: "pin", label: L("Places", "מקומות", "الأماكن", "Lugares"), page: "places" },
  polls: { icon: "vote", label: L("Polls", "סקרים", "استطلاعات", "Encuestas"), page: "polls" },
  expenses: { icon: "wallet", label: L("Expenses", "הוצאות", "المصاريف", "Gastos"), page: "expenses" },
  families: { icon: "users", label: L("Families", "משפחות", "العائلات", "Familias"), page: "families" },
  documents: { icon: "ticket", label: L("Documents", "מסמכים", "المستندات", "Documentos"), page: "documents" },
  invites: { icon: "userPlus", label: L("Invite people", "הזמנת אנשים", "دعوة أشخاص", "Invitar"), page: "invites", visibleTo: "organizers" },
  members: { icon: "users", label: L("Members", "חברים", "الأعضاء", "Miembros"), page: "members", visibleTo: "organizers" },
};

/** The default arrangement of a custom More menu: moved tabs and add-on rows first, then the group's pages. */
export const DEFAULT_MORE_GROUP: BuiltinRowId[] = ["polls", "expenses", "families", "documents", "invites", "members"];

/** The Now tab's label when Now is made of add-on cards (the built-in Now screen names itself). */
export const NOW_TAB_LABEL: Label = L("Now", "עכשיו", "الآن", "Ahora");

export function defaultBuiltins(): BuiltinEntry[] {
  return BUILTIN_PARTS.map((part) => (part.tab ? { id: part.id, enabled: true, where: part.tab.default } : { id: part.id, enabled: true }));
}
