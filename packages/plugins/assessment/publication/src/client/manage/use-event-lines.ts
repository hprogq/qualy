import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { useWhen } from '@qualy/web-runtime/when'
import { useList } from '@qualy/web-i18n'
import type {
  PublicationAudience,
  PublicationDetail,
  PublicationEvent,
  PublicationStage,
  PublicationTiming,
} from '../api.ts'
import { useMoment, useOpenWords } from '../words.ts'
import { useRanksWord, wayOf, withinWord } from './words.ts'
import * as m from '#messages'

// What was done to a publication, in lines: what each was about, and what it
// was and became. Only what is not the same is said.

export interface EventLine {
  readonly what: string | null
  readonly says: string
}

const SHOWS = {
  none: m.list_closed,
  total: m.results_total,
  groups: m.list_groups,
  items: m.list_items,
} as const

export function useEventLines(
  publication: PublicationDetail,
  stages: readonly PublicationStage[],
): (event: PublicationEvent) => readonly EventLine[] {
  const exact = useMoment()
  const { moment } = useWhen()
  const open = useOpenWords()
  const listed = useList()
  const ranksOf = useRanksWord()
  const number = useTerm(authTerms.businessNumber)
  const { levels, groups } = publication

  const timingWord = (timing: PublicationTiming): string => {
    if (timing.kind === 'stage') {
      const stage = stages.find(({ id }) => id === timing.stageId)
      return stage === undefined ? m.window_stageGone() : m.fold_timeStage({ stage: stage.name })
    }
    const { opensAt, closesAt } = timing
    return (
      open(opensAt, closesAt) ??
      (closesAt === null
        ? m.window_onConfirming()
        : m.window_onConfirmingUntil({ to: moment(Date.parse(closesAt)) }))
    )
  }
  const orderWord = (order: PublicationAudience['order']) =>
    order === 'rank'
      ? m.order_rank()
      : order === 'number'
        ? m.order_number({ businessNo: number })
        : m.order_name()
  const tiesWord = (ties: readonly string[]) => {
    const names = ties.flatMap((id) => {
      const group = groups.find((one) => one.id === id)
      return group === undefined ? [] : [[...group.inside, group.name].join(' / ')]
    })
    return names.length === 0 ? m.ties_none() : listed(names)
  }

  const between = (what: string, from: string, to: string): readonly EventLine[] =>
    from === to ? [] : [{ what, says: m.news_fromTo({ from, to }) }]

  const audienceLines = (
    from: PublicationAudience,
    to: PublicationAudience,
  ): readonly EventLine[] => {
    const lines = [
      ...between(m.fold_way(), wayOf(from), wayOf(to)),
      ...between(
        m.ranks_scope(),
        from.ranks.length === 0 ? m.ranks_off() : ranksOf(from, levels),
        to.ranks.length === 0 ? m.ranks_off() : ranksOf(to, levels),
      ),
      ...(from.others === 'none' && to.others === 'none'
        ? []
        : [
            ...between(m.set_within(), withinWord(from, levels), withinWord(to, levels)),
            ...between(m.list_shows(), SHOWS[from.others](), SHOWS[to.others]()),
            ...between(m.people_order(), orderWord(from.order), orderWord(to.order)),
            ...between(
              m.list_numbers({ businessNo: number }),
              from.numbers ? m.said_yes() : m.said_no(),
              to.numbers ? m.said_yes() : m.said_no(),
            ),
          ]),
      ...between(m.set_ties(), tiesWord(from.ties), tiesWord(to.ties)),
    ]
    // only which questions are shown is left to have changed, and there may be a hundred
    return lines.length > 0
      ? lines
      : [{ what: m.set_items(), says: m.list_itemsChanged({ count: to.items.length }) }]
  }

  return ({ kind, asOf, people, changes, check, timing, reason }) => {
    if (kind === 'made' || kind === 'remade')
      return [
        ...(asOf === null ? [] : [{ what: m.fact_asOfShort(), says: exact(asOf) }]),
        ...(people === null
          ? []
          : [{ what: m.ring_people(), says: m.units_people({ count: people }) }]),
      ]
    if (kind === 'checked')
      return check === null
        ? []
        : [
            {
              what: null,
              says:
                check.intact && check.frame && check.differences === 0
                  ? m.check_passed()
                  : m.check_notPassed(),
            },
          ]
    if (kind === 'confirmed')
      return timing === null ? [] : [{ what: m.fact_window(), says: timingWord(timing) }]
    if (kind === 'ended') return reason === null ? [] : [{ what: m.end_reason(), says: reason }]
    if (kind === 'withdrawn') return []
    return [
      ...(changes.name === undefined
        ? []
        : between(m.set_name(), changes.name.from, changes.name.to)),
      ...(changes.notes === undefined ? [] : [{ what: m.set_notes(), says: m.notes_changed() }]),
      ...(changes.timing === undefined
        ? []
        : between(m.fact_window(), timingWord(changes.timing.from), timingWord(changes.timing.to))),
      ...(changes.audience === undefined
        ? []
        : audienceLines(changes.audience.from, changes.audience.to)),
    ]
  }
}
