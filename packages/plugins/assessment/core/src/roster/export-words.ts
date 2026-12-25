import type { SupportedLocale } from '@qualy/i18n-contract'
import { type MessageRef, render, text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { column, type ExportColumn, momentsIn } from '../files/sheets.ts'
import type { PersonStanding, TopGroup } from '../scoring/standings.ts'
import type { Progress } from './progress.ts'
import type { RosterRow } from './table-db.ts'

// The columns of an exported roster, in the words the page itself uses.

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

/** one person of the file */
export interface ExportedPerson extends RosterRow {
  /** the units above their own, the closest last */
  readonly above: readonly string[]
  readonly typeName: string | null
  /** null for somebody nobody can say it of: a rule out of reach, or no longer on the roster */
  readonly comes: PersonStanding | null
  readonly removedAt: number | null
}

const PROGRESS_WORD: Readonly<Record<Progress, MessageRef>> = {
  stuck: m.records_stateStuck,
  owner: m.people_stateOwner,
  review: m.claims_stateReview,
  done: m.people_stateDone,
  none: m.people_stateNone,
}

/** the one of somebody's claims that calls for the office the most says how far they are */
export const progressOf = ({ claims }: Pick<RosterRow, 'claims'>): Progress =>
  claims.stuck > 0
    ? 'stuck'
    : claims.owner > 0
      ? 'owner'
      : claims.review > 0
        ? 'review'
        : claims.all > 0
          ? 'done'
          : 'none'

export const rosterWords = (input: {
  readonly locale: SupportedLocale
  /** the clock the round is run by */
  readonly timezone: string
  /** what the institution calls a person's number */
  readonly businessNo: string
}) => {
  const { locale, timezone, businessNo } = input
  const say = (ref: MessageRef) => render(text(ref), { locale })
  const moment = momentsIn(timezone)
  type Column = ExportColumn<ExportedPerson>
  const one = column<ExportedPerson>
  return {
    roster: say(m.people_title),
    /** who and where they are; the kind of person only where there are several, and who left only where somebody has */
    person: (has: { readonly types: boolean; readonly removed: boolean }): readonly Column[] => [
      one(say(m.records_name), 'text', 12, ({ name }) => name),
      one(businessNo, 'text', 16, (row) => row.businessNo),
      one(say(m.records_unit), 'text', 22, ({ unitName }) => unitName),
      one(say(m.people_above), 'text', 30, ({ above }) => above.join(' / ')),
      ...(has.types ? [one(say(m.people_type), 'text', 12, ({ typeName }) => typeName)] : []),
      one(say(m.people_joined), 'moment', 18, ({ joinedAt }) => moment(joinedAt)),
      ...(has.removed
        ? [one(say(m.people_removedAt), 'moment', 18, ({ removedAt }) => moment(removedAt))]
        : []),
    ],
    claims: [
      one(say(m.people_state), 'text', 14, (row) => say(PROGRESS_WORD[progressOf(row)])),
      one(say(m.people_filed), 'number', 8, ({ claims }) => claims.all),
      one(say(m.people_passed), 'number', 8, ({ claims }) => claims.settled),
      one(say(m.people_refused), 'number', 8, ({ claims }) => claims.refused),
      one(
        say(m.people_open),
        'number',
        8,
        ({ claims }) => claims.stuck + claims.owner + claims.review,
      ),
      one(say(m.people_last), 'moment', 18, ({ lastAt }) => moment(lastAt)),
    ] satisfies readonly Column[],
    points: (groups: readonly TopGroup[]): readonly Column[] => [
      one(say(m.people_total), 'amount', 10, ({ comes }) => comes?.total ?? null),
      ...groups.map(({ name }, at) =>
        one(name, 'amount', 10, ({ comes }) => comes?.points[at] ?? null),
      ),
    ],
    /** what each question came to: nothing where nothing was filed on it */
    items: (items: readonly { readonly id: string; readonly title: string }[]): readonly Column[] =>
      items.map(({ id, title }) =>
        one(title, 'amount', 10, ({ comes }) => comes?.items.get(id) ?? null),
      ),
  }
}
