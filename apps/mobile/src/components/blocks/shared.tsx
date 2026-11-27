import { type AnyBlock, DIRECTIONAL_ICONS, type Label, labelText, type LayoutAction, type LayoutIconName } from "@together/shared/layout/client";
import { colors } from "@together/shared/tokens";
import { type Href, router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import {
  BookOpen,
  Bus,
  CalendarDays,
  Camera,
  Clock,
  Compass,
  Ellipsis,
  Flag,
  Footprints,
  Gamepad2,
  Gift,
  Heart,
  House,
  Info,
  LayoutGrid,
  Link,
  ListChecks,
  type LucideIcon,
  Map as MapIcon,
  MapPin,
  MessageCircle,
  Mountain,
  Phone,
  Puzzle,
  Settings,
  Sparkles,
  Star,
  Sun,
  Tent,
  Ticket,
  Trophy,
  UserPlus,
  UserRound,
  Users,
  Utensils,
  Vote,
  Wallet,
  Bell,
} from "lucide-react-native";
import { Component, type ReactNode, useCallback } from "react";
import { Linking, View } from "react-native";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { useLocale } from "@/lib/i18n";
import { useTripLayout, useTripPath } from "@/lib/layout";
import { useTrip } from "@/lib/trip";

/** What every block component receives. `config` was validated on the server when the layout was saved. */
export interface BlockProps<C = Record<string, unknown>> {
  block: AnyBlock;
  config: C;
}

/** Layout icon names → the lucide components the app draws (packages/shared/src/layout/icons.ts). */
const LUCIDE: Record<LayoutIconName, LucideIcon> = {
  sun: Sun,
  sparkles: Sparkles,
  calendar: CalendarDays,
  pin: MapPin,
  more: Ellipsis,
  map: MapIcon,
  gamepad: Gamepad2,
  trophy: Trophy,
  puzzle: Puzzle,
  mountain: Mountain,
  hiking: Footprints,
  tent: Tent,
  compass: Compass,
  flag: Flag,
  checklist: ListChecks,
  star: Star,
  heart: Heart,
  info: Info,
  book: BookOpen,
  camera: Camera,
  users: Users,
  user: UserRound,
  userPlus: UserPlus,
  home: House,
  ticket: Ticket,
  wallet: Wallet,
  vote: Vote,
  bell: Bell,
  gift: Gift,
  phone: Phone,
  message: MessageCircle,
  link: Link,
  utensils: Utensils,
  bus: Bus,
  clock: Clock,
  settings: Settings,
  grid: LayoutGrid,
};

export function LayoutIcon({ name, size = 18, color = colors.ink700 }: { name: LayoutIconName | undefined; size?: number; color?: string }) {
  const glyph = (name && LUCIDE[name]) || Star;
  return <Icon icon={glyph} size={size} color={color} flip={Boolean(name && DIRECTIONAL_ICONS.includes(name))} />;
}

export function lucideFor(name: LayoutIconName | undefined): LucideIcon {
  return (name && LUCIDE[name]) || Star;
}

/** A label in the app's language (fallback English → any). */
export function useLabel() {
  const { locale } = useLocale();
  return useCallback((label: Label | undefined | null) => labelText(label, locale), [locale]);
}

/** Runs a button / card / More-row action. */
export function useRunAction() {
  const { id } = useTrip();
  const layout = useTripLayout();
  const tripPath = useTripPath();
  return useCallback(
    (action: LayoutAction | undefined) => {
      if (!action) return;
      switch (action.kind) {
        case "screen": {
          const tab = layout?.tabs.find((candidate) => candidate.screen.id === action.screen);
          if (tab) router.navigate(`/t/${id}${tab.route === "index" ? "" : `/${tab.route}`}` as Href);
          else router.push(`/t/${id}/s/${action.screen}` as Href);
          return;
        }
        case "page":
          if (action.page === "myTrips") router.replace("/trips");
          else if (action.page === "account") router.push("/account");
          else if (action.page === "guide" || action.page === "schedule" || action.page === "places") router.push(`/t/${id}${tripPath(`/${action.page}`)}` as Href);
          else router.push(`/t/${id}/${action.page}` as Href);
          return;
        case "url":
          void WebBrowser.openBrowserAsync(action.url).catch(() => undefined);
          return;
        case "call":
          void Linking.openURL(`tel:${action.phone.replace(/[^+\d]/g, "")}`).catch(() => undefined);
          return;
        case "whatsapp": {
          const digits = action.phone.replace(/\D/g, "");
          void Linking.openURL(`https://wa.me/${digits}${action.text ? `?text=${encodeURIComponent(action.text)}` : ""}`).catch(() => undefined);
          return;
        }
      }
    },
    [id, layout, tripPath]
  );
}

/** The block's section title (start-aligned). */
export function BlockTitle({ title, trailing }: { title: string; trailing?: ReactNode }) {
  if (!title && !trailing) return null;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <Text variant="title" style={{ flex: 1 }}>
        {title}
      </Text>
      {trailing}
    </View>
  );
}

/** One block failing never takes the screen down: it just disappears. */
export class BlockBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    // Rendered blocks come from data; a broken one is skipped silently (Sentry still sees the error in production)
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
