import {
  CalendarIcon,
  HashIcon,
  ListIcon,
  type LucideIcon,
  PaperclipIcon,
  ToggleLeftIcon,
  TypeIcon,
} from 'lucide-react'

/** what may be asked for or taken: words, a number, a day, one of a few, yes or no, a file */
export type ValueKind =
  | 'text'
  | 'integer'
  | 'decimal'
  | 'date'
  | 'choice'
  | 'boolean'
  | 'attachment'

/** what kind of value something is, by its sign: the same wherever one is told */
export const KIND_ICON: Readonly<Record<ValueKind, LucideIcon>> = {
  text: TypeIcon,
  integer: HashIcon,
  decimal: HashIcon,
  date: CalendarIcon,
  choice: ListIcon,
  boolean: ToggleLeftIcon,
  attachment: PaperclipIcon,
}
