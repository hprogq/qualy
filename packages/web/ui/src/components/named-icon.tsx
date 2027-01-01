import type { ComponentType, SVGProps } from 'react'
import {
  BookAIcon,
  BookOpenTextIcon,
  BoxIcon,
  BriefcaseIcon,
  Building2Icon,
  NetworkIcon,
  CalendarClockIcon,
  ChartColumnIcon,
  ChartLineIcon,
  ClipboardListIcon,
  FileCheckIcon,
  FileTextIcon,
  GitCompareArrowsIcon,
  GraduationCapIcon,
  HardDriveIcon,
  HistoryIcon,
  IdCardIcon,
  InboxIcon,
  KeyRoundIcon,
  LayoutDashboardIcon,
  LibraryIcon,
  ListChecksIcon,
  ListPlusIcon,
  MegaphoneIcon,
  PenLineIcon,
  ScaleIcon,
  ScanSearchIcon,
  ScrollTextIcon,
  SearchCheckIcon,
  Settings2Icon,
  SettingsIcon,
  ShieldCheckIcon,
  SigmaIcon,
  SparkleIcon,
  SquareFunctionIcon,
  StampIcon,
  Table2Icon,
  TextAlignStartIcon,
  UserRoundIcon,
  UsersIcon,
} from 'lucide-react'

// The drawings a plugin may ask for by name: for an entry of the navigation,
// for a kind of thing the assistant speaks of.
//
// What a plugin says is data on the wire, so it carries a name and never a
// component: one that shipped a React element would have to be loaded before
// a shell could draw its own rail. What a name looks like is decided here,
// once, which is what makes all of them one set of drawings rather than
// however many icon libraries the plugins happen to depend on.
//
// Only names something asks for are here. An unknown one draws nothing: an
// entry is legible without its icon, and a missing drawing must never cost
// the reader the way in.

const ICONS: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  'book-a': BookAIcon,
  'book-open-text': BookOpenTextIcon,
  box: BoxIcon,
  briefcase: BriefcaseIcon,
  'building-2': Building2Icon,
  network: NetworkIcon,
  'calendar-clock': CalendarClockIcon,
  'chart-column': ChartColumnIcon,
  'chart-line': ChartLineIcon,
  'clipboard-list': ClipboardListIcon,
  'file-check': FileCheckIcon,
  'file-text': FileTextIcon,
  'git-compare-arrows': GitCompareArrowsIcon,
  'graduation-cap': GraduationCapIcon,
  'hard-drive': HardDriveIcon,
  history: HistoryIcon,
  'id-card': IdCardIcon,
  inbox: InboxIcon,
  'key-round': KeyRoundIcon,
  'layout-dashboard': LayoutDashboardIcon,
  library: LibraryIcon,
  'list-checks': ListChecksIcon,
  'list-plus': ListPlusIcon,
  megaphone: MegaphoneIcon,
  'pen-line': PenLineIcon,
  scale: ScaleIcon,
  'scan-search': ScanSearchIcon,
  'scroll-text': ScrollTextIcon,
  'search-check': SearchCheckIcon,
  'settings-2': Settings2Icon,
  settings: SettingsIcon,
  'shield-check': ShieldCheckIcon,
  sigma: SigmaIcon,
  sparkle: SparkleIcon,
  'square-function': SquareFunctionIcon,
  stamp: StampIcon,
  'table-2': Table2Icon,
  'text-align-start': TextAlignStartIcon,
  'user-round': UserRoundIcon,
  users: UsersIcon,
}

export function NamedIcon({
  name,
  className,
}: {
  name?: string | undefined
  className?: string | undefined
}) {
  const Icon = name === undefined ? undefined : ICONS[name]
  return Icon ? <Icon aria-hidden className={className} /> : null
}
