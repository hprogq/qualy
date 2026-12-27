import type { Message } from '@qualy/i18n-contract'
import type { ColumnKind } from '@qualy/table'
import * as m from '#messages'

const KINDS: Partial<Record<ColumnKind, Message>> = {
  text: m.typeText,
  choice: m.typeChoice,
  number: m.typeNumber,
  date: m.typeDate,
  'yes-no': m.typeYesNo,
  files: m.typeFiles,
}

/** what kind of answer a field takes, as the editor of a question names it */
export const kindWord = (kind: ColumnKind): string => KINDS[kind]?.() ?? ''
