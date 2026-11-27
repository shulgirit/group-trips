/**
 * The icon vocabulary a layout may use. One name → a lucide icon (blocks, More rows, admin; the same export name in
 * lucide-react and lucide-react-native) and the system symbols the native tab bar needs (SF Symbols on iOS, Material
 * Symbols on Android — the tab bar can't draw lucide icons). Adding a name here is enough for every surface.
 */
export const LAYOUT_ICONS = {
  sun: { lucide: "Sun", sf: { default: "sun.horizon", selected: "sun.horizon.fill" }, md: "today" },
  sparkles: { lucide: "Sparkles", sf: "sparkles", md: "auto_awesome" },
  calendar: { lucide: "CalendarDays", sf: "calendar", md: "calendar_month" },
  pin: { lucide: "MapPin", sf: { default: "mappin.and.ellipse", selected: "mappin.and.ellipse" }, md: "location_on" },
  more: { lucide: "Ellipsis", sf: "ellipsis.circle", md: "more_horiz" },
  map: { lucide: "Map", sf: "map", md: "map" },
  gamepad: { lucide: "Gamepad2", sf: "gamecontroller", md: "sports_esports" },
  trophy: { lucide: "Trophy", sf: "trophy", md: "emoji_events" },
  puzzle: { lucide: "Puzzle", sf: "puzzlepiece", md: "extension" },
  mountain: { lucide: "Mountain", sf: "mountain.2", md: "landscape" },
  hiking: { lucide: "Footprints", sf: "figure.hiking", md: "hiking" },
  tent: { lucide: "Tent", sf: "tent", md: "camping" },
  compass: { lucide: "Compass", sf: "safari", md: "explore" },
  flag: { lucide: "Flag", sf: "flag", md: "flag" },
  checklist: { lucide: "ListChecks", sf: "checklist", md: "checklist" },
  star: { lucide: "Star", sf: "star", md: "star" },
  heart: { lucide: "Heart", sf: "heart", md: "favorite" },
  info: { lucide: "Info", sf: "info.circle", md: "info" },
  book: { lucide: "BookOpen", sf: "book", md: "menu_book" },
  camera: { lucide: "Camera", sf: "camera", md: "photo_camera" },
  users: { lucide: "Users", sf: "person.3", md: "group" },
  user: { lucide: "UserRound", sf: "person.crop.circle", md: "account_circle" },
  userPlus: { lucide: "UserPlus", sf: "person.badge.plus", md: "person_add" },
  home: { lucide: "House", sf: "house", md: "home" },
  ticket: { lucide: "Ticket", sf: "ticket", md: "confirmation_number" },
  wallet: { lucide: "Wallet", sf: "creditcard", md: "account_balance_wallet" },
  vote: { lucide: "Vote", sf: "checkmark.rectangle.stack", md: "how_to_vote" },
  bell: { lucide: "Bell", sf: "bell", md: "notifications" },
  gift: { lucide: "Gift", sf: "gift", md: "redeem" },
  phone: { lucide: "Phone", sf: "phone", md: "call" },
  message: { lucide: "MessageCircle", sf: "message", md: "chat" },
  link: { lucide: "Link", sf: "link", md: "link" },
  utensils: { lucide: "Utensils", sf: "fork.knife", md: "restaurant" },
  bus: { lucide: "Bus", sf: "bus", md: "directions_bus" },
  clock: { lucide: "Clock", sf: "clock", md: "schedule" },
  settings: { lucide: "Settings", sf: "gearshape", md: "settings" },
  grid: { lucide: "LayoutGrid", sf: "square.grid.2x2", md: "grid_view" },
} as const satisfies Record<string, { lucide: string; sf: string | { default: string; selected: string }; md: string }>;

export type LayoutIconName = keyof typeof LAYOUT_ICONS;
export const LAYOUT_ICON_NAMES = Object.keys(LAYOUT_ICONS) as LayoutIconName[];
export const isLayoutIcon = (name: unknown): name is LayoutIconName => typeof name === "string" && name in LAYOUT_ICONS;

/** Directional icons that mirror in right-to-left languages. */
export const DIRECTIONAL_ICONS: readonly LayoutIconName[] = ["hiking", "bus", "message"];
