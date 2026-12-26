import type { SupportedLocale } from '@qualy/i18n-contract'
import { type MessageRef, render, text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { column, type ExportColumn, momentsIn } from '../files/sheets.ts'
import { amountOf, type Column } from './figures.ts'
import type { FlowColumn } from './flow.ts'
import type { Again } from './kinds.ts'
import { chanceOf, isCompared, offBy, RARE } from './limits.ts'
import type { UnitStatistics } from './places.ts'
import type { ReviewerLine, StepLine } from './reviewed.ts'
import type { AgainTold, RefusedFor } from './reviews-db.ts'
import type { GroupLine, ItemLine } from './scores.ts'
import type { FiledBy } from './sheet.ts'

// The sheets of a round's statistics, in the words the page itself uses.

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

const FILED_BY: Readonly<Record<FiledBy, MessageRef>> = {
  participant: m.statistics_byParticipant,
  office: m.statistics_byOffice,
  rule: m.statistics_byRule,
}
const AGAIN_BY: Readonly<Record<Again, MessageRef>> = {
  later: m.statistics_againLater,
  appeal: m.statistics_againAppeal,
  reopen: m.statistics_againReopen,
  anew: m.statistics_againAnew,
}

/** a figure with its name, one to a row */
export interface Said {
  readonly name: string
  readonly value: string
}

const parts = (some: number, all: number): number | null => (all === 0 ? null : some / all)
const hours = (seconds: number | null): number | null =>
  seconds === null ? null : Math.round(seconds / 360) / 10
const points = (part: number): number => Math.round(part * 1000) / 10
const amount = (value: number | null): string | null => (value === null ? null : amountOf(value))

export const statisticsWords = (input: {
  readonly locale: SupportedLocale
  /** the clock the round is run by */
  readonly timezone: string
}) => {
  const { locale, timezone } = input
  const say = (ref: MessageRef) => render(text(ref), { locale })
  /** a figure of one kind of unit, by the name of that kind */
  const ofLevel = (ref: MessageRef<{ level: string | number }>, level: string) =>
    render(text(ref, { level }), { locale })
  const moment = momentsIn(timezone)
  const several = locale === 'zh-CN' ? '、' : ', '
  const stepName = ({ label, roleNames }: Pick<StepLine, 'label' | 'roleNames'>) =>
    label ?? roleNames.join(several)
  const percent = (part: number | null) => (part === null ? '' : `${(part * 100).toFixed(1)}%`)
  return {
    say,
    ofLevel,
    moment,
    percent,
    several,
    stepName,
    said: [
      column<Said>(say(m.statistics_measure), 'text', 24, ({ name }) => name),
      column<Said>(say(m.statistics_value), 'text', 32, ({ value }) => value),
    ],
    spread: [
      column<Column & { from: number; to: number }>(say(m.statistics_from), 'amount', 12, (row) =>
        amountOf(row.from),
      ),
      column<Column & { from: number; to: number }>(say(m.statistics_to), 'amount', 12, (row) =>
        amountOf(row.to),
      ),
      column<Column>(
        say(m.statistics_people),
        'number',
        10,
        ({ inside, near, outside }) => inside + near + outside,
      ),
      column<Column>(say(m.statistics_inside), 'number', 10, ({ inside }) => inside),
      column<Column>(say(m.statistics_close), 'number', 10, ({ near }) => near),
      column<Column>(say(m.statistics_outside), 'number', 10, ({ outside }) => outside),
    ] as readonly ExportColumn<Column & { from: number; to: number }>[],
    groups: (nameOf: (id: string | null) => string | null): readonly ExportColumn<GroupLine>[] => [
      column<GroupLine>(say(m.statistics_group), 'text', 24, ({ name }) => name),
      column<GroupLine>(say(m.statistics_above), 'text', 24, ({ parentId }) => nameOf(parentId)),
      column<GroupLine>(say(m.statistics_cap), 'amount', 10, ({ cap }) => amount(cap)),
      column<GroupLine>(say(m.statistics_mean), 'amount', 10, ({ mean }) => amountOf(mean)),
      column<GroupLine>(say(m.statistics_rate), 'share', 10, ({ mean, cap }) =>
        cap === null ? null : parts(mean, cap),
      ),
      column<GroupLine>(say(m.statistics_deviation), 'amount', 10, ({ deviation }) =>
        amount(deviation),
      ),
      column<GroupLine>(say(m.statistics_full), 'share', 12, ({ full }) => full),
      column<GroupLine>(say(m.statistics_part), 'share', 12, ({ part }) => part),
      column<GroupLine>(say(m.statistics_moved), 'share', 12, ({ moved }) => moved),
    ],
    units: [
      column(say(m.statistics_level), 'text', 14, ({ level }) => level),
      column(say(m.statistics_unit), 'text', 26, ({ name }) => name),
      column(say(m.statistics_people), 'number', 10, ({ people }) => people),
      column(say(m.statistics_median), 'amount', 10, ({ median }) => amountOf(median)),
      column(say(m.statistics_mean), 'amount', 10, ({ mean }) => amountOf(mean)),
      column(say(m.statistics_deviation), 'amount', 10, ({ deviation }) => amount(deviation)),
      column(say(m.statistics_reached), 'number', 10, ({ inside }) => inside),
      column(say(m.statistics_reachedShare), 'share', 10, ({ inside, people }) =>
        inside === null ? null : parts(inside, people),
      ),
    ] satisfies readonly ExportColumn<UnitStatistics & { level: string; name: string }>[],
    items: (
      people: number,
      groupName: (id: string) => string | null,
    ): readonly ExportColumn<ItemLine>[] => [
      column<ItemLine>(say(m.statistics_item), 'text', 26, ({ title }) => title),
      column<ItemLine>(say(m.statistics_group), 'text', 18, ({ groupId }) => groupName(groupId)),
      column<ItemLine>(say(m.statistics_filedBy), 'text', 14, ({ by }) => say(FILED_BY[by])),
      column<ItemLine>(say(m.statistics_filed), 'number', 10, ({ claims }) =>
        claims === null ? null : claims.filed,
      ),
      column<ItemLine>(say(m.statistics_scored), 'number', 10, (row) => row.people),
      column<ItemLine>(say(m.statistics_taking), 'share', 10, (row) => parts(row.people, people)),
      // what the office recorded was never put to a reviewer
      ...(
        [
          [m.statistics_passed, 'number', ({ passed }) => passed],
          [m.statistics_refused, 'number', ({ refused }) => refused],
          [
            m.statistics_passRate,
            'share',
            ({ passed, refused }) => parts(passed, passed + refused),
          ],
          [m.statistics_concludedIn, 'number', ({ middle }) => hours(middle)],
        ] satisfies readonly [
          MessageRef,
          'number' | 'share',
          (claims: NonNullable<ItemLine['claims']>) => number | null,
        ][]
      ).map(([name, kind, of]) =>
        column<ItemLine>(say(name), kind, 10, ({ by, claims }) =>
          by !== 'participant' || claims === null ? null : of(claims),
        ),
      ),
      column<ItemLine>(say(m.statistics_perPerson), 'amount', 10, ({ mean }) => amount(mean)),
      column<ItemLine>(say(m.statistics_part), 'share', 12, ({ part }) => part),
      column<ItemLine>(say(m.statistics_moved), 'share', 12, ({ moved }) => moved),
    ],
    flow: [
      column(say(m.statistics_time), 'moment', 18, ({ at }) => moment(at)),
      column(say(m.statistics_passed), 'number', 10, ({ passed }) => passed),
      column(say(m.statistics_refused), 'number', 10, ({ refused }) => refused),
      column(say(m.statistics_reviewing), 'number', 10, ({ reviewing }) => reviewing),
      column(say(m.statistics_waiting), 'number', 14, ({ waiting }) => waiting),
    ] satisfies readonly ExportColumn<FlowColumn>[],
    steps: (at: number): readonly ExportColumn<StepLine>[] => [
      column<StepLine>(say(m.statistics_step), 'text', 22, stepName),
      column<StepLine>(say(m.statistics_route), 'text', 12, ({ route }) =>
        say(route === 'normal' ? m.statistics_routeNormal : m.statistics_routeEscalation),
      ),
      column<StepLine>(say(m.statistics_pending), 'number', 10, ({ pending }) => pending),
      column<StepLine>(say(m.statistics_longestHours), 'number', 10, ({ since }) =>
        since === null ? null : hours((at - since) / 1000),
      ),
      column<StepLine>(say(m.statistics_judged), 'number', 10, ({ done }) => done),
      column<StepLine>(say(m.statistics_passed), 'number', 10, ({ passed }) => passed),
      column<StepLine>(say(m.statistics_refused), 'number', 10, ({ refused }) => refused),
      column<StepLine>(say(m.statistics_passRate), 'share', 10, ({ passed, refused }) =>
        parts(passed, passed + refused),
      ),
      column<StepLine>(say(m.statistics_middleHours), 'number', 12, ({ times }) =>
        hours(times?.middle ?? null),
      ),
      column<StepLine>(say(m.statistics_ninetiethHours), 'number', 12, ({ times }) =>
        hours(times?.ninetieth ?? null),
      ),
    ],
    reviewers: [
      column(say(m.statistics_step), 'text', 22, ({ step }) => step),
      column(say(m.statistics_reviewer), 'text', 12, ({ name }) => name),
      column(say(m.statistics_unit), 'text', 22, ({ unitName }) => unitName),
      column(say(m.statistics_judged), 'number', 10, ({ judged }) => judged),
      column(say(m.statistics_passed), 'number', 10, ({ passed }) => passed),
      column(say(m.statistics_passRate), 'share', 10, ({ judged, passed }) =>
        parts(passed, judged),
      ),
      column(say(m.statistics_expectedRate), 'share', 10, ({ judged, expected }) =>
        parts(expected, judged),
      ),
      // nobody is held against the others by a few claims
      column(say(m.statistics_off), 'number', 12, (row) =>
        isCompared(row) ? points(offBy(row)) : null,
      ),
      column(say(m.statistics_limit), 'number', 12, (row) =>
        isCompared(row) ? points(chanceOf(row, RARE)) : null,
      ),
      column(say(m.statistics_middleHours), 'number', 12, ({ middle }) => hours(middle)),
    ] satisfies readonly ExportColumn<ReviewerLine & { step: string }>[],
    again: [
      column(say(m.statistics_againBy), 'text', 14, ({ by }) => say(AGAIN_BY[by])),
      column(say(m.statistics_times), 'number', 10, ({ many }) => many),
      column(say(m.statistics_kept), 'number', 10, ({ many, other }) => many - other),
      column(say(m.statistics_changed), 'number', 10, ({ other }) => other),
      column(say(m.statistics_changeRate), 'share', 10, ({ many, other }) => parts(other, many)),
    ] satisfies readonly ExportColumn<AgainTold>[],
    reasons: (all: number): readonly ExportColumn<RefusedFor>[] => [
      column<RefusedFor>(say(m.statistics_reason), 'text', 30, ({ words }) => words),
      column<RefusedFor>(say(m.statistics_times), 'number', 10, ({ many }) => many),
      column<RefusedFor>(say(m.statistics_share), 'share', 10, ({ many }) => parts(many, all)),
    ],
    m,
  }
}
