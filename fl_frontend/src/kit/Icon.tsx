// Each from its own module, so a test loading the kit loads these icons, not the whole set.
import Ban from "lucide-react/icons/ban";
import BookOpen from "lucide-react/icons/book-open";
import Calendar from "lucide-react/icons/calendar";
import CalendarDays from "lucide-react/icons/calendar-days";
import CalendarRange from "lucide-react/icons/calendar-range";
import CalendarSync from "lucide-react/icons/calendar-sync";
import Check from "lucide-react/icons/check";
import ChevronDown from "lucide-react/icons/chevron-down";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import CircleCheck from "lucide-react/icons/circle-check";
import CircleX from "lucide-react/icons/circle-x";
import ClipboardList from "lucide-react/icons/clipboard-list";
import Clock from "lucide-react/icons/clock";
import Ellipsis from "lucide-react/icons/ellipsis";
import EyeOff from "lucide-react/icons/eye-off";
import FileText from "lucide-react/icons/file-text";
import Flag from "lucide-react/icons/flag";
import Football from "lucide-react/icons/football";
import Goal from "lucide-react/icons/goal";
import GraduationCap from "lucide-react/icons/graduation-cap";
import HandCoins from "lucide-react/icons/hand-coins";
import Image from "lucide-react/icons/image";
import Info from "lucide-react/icons/info";
import LayoutDashboard from "lucide-react/icons/layout-dashboard";
import ListFilter from "lucide-react/icons/list-filter";
import ListOrdered from "lucide-react/icons/list-ordered";
import LoaderCircle from "lucide-react/icons/loader-circle";
import Lock from "lucide-react/icons/lock";
import LogIn from "lucide-react/icons/log-in";
import Mail from "lucide-react/icons/mail";
import Mails from "lucide-react/icons/mails";
import MapPin from "lucide-react/icons/map-pin";
import Medal from "lucide-react/icons/medal";
import Menu from "lucide-react/icons/menu";
import Monitor from "lucide-react/icons/monitor";
import Moon from "lucide-react/icons/moon";
import PanelLeft from "lucide-react/icons/panel-left";
import Plus from "lucide-react/icons/plus";
import ScrollText from "lucide-react/icons/scroll-text";
import Search from "lucide-react/icons/search";
import Shield from "lucide-react/icons/shield";
import Sun from "lucide-react/icons/sun";
import Ticket from "lucide-react/icons/ticket";
import Trash from "lucide-react/icons/trash-2";
import TriangleAlert from "lucide-react/icons/triangle-alert";
import Trophy from "lucide-react/icons/trophy";
import User from "lucide-react/icons/user";
import UserPlus from "lucide-react/icons/user-plus";
import Users from "lucide-react/icons/users";
import Whistle from "lucide-react/icons/whistle";
import X from "lucide-react/icons/x";

import { tv } from "./tv";

/** What a glyph is handed: Lucide's drawings take all three, a network's mark its box's class alone. */
type GlyphProps = { className?: string; strokeWidth?: number; "aria-hidden"?: boolean };

/**
 * Instagram's and Threads' marks, which Lucide does not draw: each one's file under `public/icons/` as a
 * mask over the text colour, so the mark takes the theme's colour as a Lucide glyph does.
 */
const network = tv({
  base: "inline-block bg-current mask-contain mask-center mask-no-repeat",
  variants: {
    mark: {
      instagram: "mask-[url('/icons/instagram.svg')]",
      threads: "mask-[url('/icons/threads.svg')]",
    },
  },
});

const Instagram = ({ className }: GlyphProps) => (
  <span
    aria-hidden
    className={network({ mark: "instagram", className })}
  />
);

const Threads = ({ className }: GlyphProps) => (
  <span
    aria-hidden
    className={network({ mark: "threads", className })}
  />
);

/**
 * Every glyph by what it means rather than by its drawing, one name per meaning and no drawing under two names, so a
 * reader learns each mark once.
 */
const GLYPHS = {
  // A record created where its list shows, before the act's label.
  create: Plus,
  // „Konto“ at the collapsed rail's foot, signed out, leading to the sign-in: an arrow into a door frame.
  signin: LogIn,
  expand: ChevronDown,
  // The theme row's three: the moon for the dark theme, the sun for the light, the screen for the system's.
  dark: Moon,
  // An outcome is a mark in a ring: the bare check is an item chosen, the bare cross a close or a clear.
  done: CircleCheck,
  error: CircleX,
  filter: ListFilter,
  check: Check,
  light: Sun,
  info: Info,
  calendar: Calendar,
  loading: LoaderCircle,
  more: Ellipsis,
  menu: Menu,
  // The season button collapsed to its glyph: a calendar with the cycling arrows, switching between seasons,
  // apart from the plain range of `saisons`, the page listing them.
  saison: CalendarSync,
  close: X,
  // One glyph in both states of the rail, the tooltip and `aria-expanded` saying which way the next press goes.
  sidebar: PanelLeft,
  search: Search,
  system: Monitor,
  // A time of day, the pop-up's „Uhrzeit“; the date beside it is `calendar`, and the dated fixtures `spielplan`.
  time: Clock,
  forward: ChevronRight,
  warning: TriangleAlert,
  back: ChevronLeft,
  // A field its record holds fixed, and Konto's „Sicherheit“, since the administration's shield names the administrators.
  locked: Lock,
  report: Flag,
  tickets: Ticket,
  // A goal scored, beside its scorer in a match's events; Lucide names the round ball „football“.
  tor: Football,

  // A frame's menu pages, one glyph each, so no two entries of a rail or a phone bar share a mark.
  overview: LayoutDashboard,
  saisons: CalendarRange,
  // A season's matches, a calendar with its days marked reading as dated fixtures, the bare one left to `calendar`.
  spielplan: CalendarDays,
  tabelle: ListOrdered,
  kORunde: Trophy,
  torschuetzen: Medal,
  spielorte: MapPin,
  schiedsrichter: Whistle,
  bewerbungen: FileText,
  guide: BookOpen,
  teams: Users,
  spieler: User,
  registrierungen: UserPlus,
  logo: Image,
  administrators: Shield,
  banList: Ban,
  erasures: Trash,
  // A consent withdrawn by mail, drawn as what it mostly withholds: a name or a photo no longer shown.
  withdrawals: EyeOff,
  // An e-mail address: the administration's address changes, and the league's own on the question door and Kontakt.
  email: Mail,
  // The mails the site sends, apart from the one address `email` marks.
  mails: Mails,
  log: ScrollText,
  // Konto's pages beside Anmeldung's `signin` and Sicherheit's `locked`: the person's own entries as a list on a
  // clipboard.
  entries: ClipboardList,

  // The landing's: its three pillars, who plays (the Abi year), how it is played and what the takings pay
  // for; and the two networks the league posts on.
  pupils: GraduationCap,
  play: Goal,
  proceeds: HandCoins,
  instagram: Instagram,
  threads: Threads,
};

export type IconName = keyof typeof GLYPHS;

/**
 * Each size in rem, named by its pixels at a 16-px root, so a glyph grows with the reader's font size where Lucide's own
 * `size` would write fixed pixels.
 */
const glyph = tv({
  base: "shrink-0",
  variants: {
    size: {
      12: "size-3",
      16: "size-4",
      18: "size-4.5",
    },
    spinning: {
      // Spins under reduced motion too: a busy state that stops reads as stuck.
      true: "animate-spin",
    },
  },
});

/**
 * Lucide draws on a 24-unit grid at a 2-unit stroke; the 12-px glyph, a checkbox's tick or a field's lock, takes a
 * 3-unit stroke so it keeps its weight at the smaller size.
 */
const STROKE = { 12: 3, 16: 2, 18: 2 } as const;

/** A glyph hidden from assistive technology, since the control carrying it is named by its label. */
export function Icon({ glyph: name, size, spinning = false }: { glyph: IconName; size: 12 | 16 | 18; spinning?: boolean }) {
  const Glyph = GLYPHS[name];
  return (
    <Glyph
      aria-hidden
      strokeWidth={STROKE[size]}
      className={glyph({ size, spinning })}
    />
  );
}
