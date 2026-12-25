import type { Message } from '@qualy/i18n-contract'
import type { ColumnKind } from '../../claims-table/columns.ts'
import * as m from '#messages'

const KINDS: Partial<Record<ColumnKind, Message>> = {
  text: m.items_typeText,
  choice: m.items_typeSingleChoice,
  number: m.items_typeNumber,
  date: m.items_typeDate,
  'yes-no': m.items_typeBoolean,
  files: m.items_typeAttachment,
}

/** what kind of answer a field takes, as the editor of a question names it */
export const kindWord = (kind: ColumnKind): string => KINDS[kind]?.() ?? ''
