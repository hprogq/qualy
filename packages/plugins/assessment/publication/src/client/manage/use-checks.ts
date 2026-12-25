import { useApiQuery } from '@qualy/web-runtime'
import { useWhen } from '@qualy/plugin-assessment/client/round'
import { useQuery } from '@qualy/web-runtime/query'
import type { PublicationChecks, PublicationDetail, PublicationSince } from '../api.ts'
import { publicationApi } from '../api.ts'
import { checksRead } from '../reads.ts'
import type { CheckKind } from './tabs.ts'
import * as m from '#messages'

// What there is to look over about a publication, each with how it stands: in
// order, worth a look, or only worth knowing. Nothing here stops anybody; it
// says where to look.

export interface Check {
  readonly kind: CheckKind
  readonly state: 'ok' | 'warn' | 'info' | 'wait'
  readonly name: string
  /** what it comes to, in a few words under its name */
  readonly about: string
  /** and in a figure or a word at the end of its line */
  readonly says: string
  /** said before it is confirmed; null where there is nothing to say */
  readonly note: string | null
}

const figure = (count: number) => m.figure_people({ count })

const uncountedOf = ({ uncounted: { reviewing, unsent } }: PublicationChecks): Check => {
  const count = reviewing + unsent
  return {
    kind: 'uncounted',
    state: count === 0 ? 'ok' : 'warn',
    name: m.check_uncounted(),
    about: count === 0 ? m.check_uncountedNone() : m.check_uncountedSome({ reviewing, unsent }),
    says: figure(count),
    note:
      reviewing > 0 && unsent > 0
        ? m.note_uncounted({ reviewing, unsent })
        : reviewing > 0
          ? m.note_reviewing({ count: reviewing })
          : unsent > 0
            ? m.note_unsent({ count: unsent })
            : null,
  }
}

/** who shares a place matters to those who are told it, and to nobody where no places are */
const tiesOf = ({ ties: { people, groups } }: PublicationChecks, told: boolean): Check => ({
  kind: 'ties',
  state: people === 0 ? 'ok' : told ? 'warn' : 'info',
  name: m.check_ties(),
  about: people === 0 ? m.check_tiesNone() : m.check_tiesSome({ groups }),
  says: figure(people),
  note: people === 0 || !told ? null : m.note_ties({ people }),
})

const movedWord = ({ people, up, down }: { people: number; up: number; down: number }) =>
  up + down > 0
    ? m.check_places({ count: up + down })
    : people > 0
      ? m.check_placesNone()
      : m.check_sameResults()

const sinceOf = (since: PublicationSince | undefined, waits: boolean): Check => ({
  kind: 'since',
  state: since === undefined ? 'wait' : since.people === 0 ? 'ok' : 'warn',
  name: m.check_since(),
  about: since === undefined ? (waits ? m.check_working() : m.check_unknown()) : movedWord(since),
  says: since === undefined ? '' : figure(since.people),
  note: since === undefined || since.people === 0 ? null : m.note_since({ people: since.people }),
})

const rulesOf = (since: PublicationSince | undefined, waits: boolean): Check => {
  const count = since?.rules.length ?? 0
  return {
    kind: 'rules',
    state: since === undefined ? 'wait' : count === 0 ? 'ok' : 'warn',
    name: m.check_rules(),
    about:
      since === undefined
        ? waits
          ? m.check_working()
          : m.check_unknown()
        : count === 0
          ? m.check_rulesNone()
          : m.check_rulesSome({ count }),
    says: since === undefined ? '' : count === 0 ? m.check_same() : figure(count),
    note: count === 0 ? null : m.note_rules({ count }),
  }
}

export function useChecks(publication: PublicationDetail, enabled = true) {
  const query = useApiQuery(publicationApi).assessmentPublication
  const { moment } = useWhen()
  const read = useQuery({
    ...query.getPublicationChecks.queryOptions(checksRead(publication.id)),
    staleTime: 30_000,
    enabled,
  })
  // the whole round is worked out once more for it, so it follows by itself
  const since = useQuery({
    ...query.getPublicationSince.queryOptions(checksRead(publication.id)),
    staleTime: 60_000,
    enabled,
  })
  const { data } = read
  const whole = (checked: PublicationChecks['checked']): Check => ({
    kind: 'whole',
    state: checked === null ? 'wait' : checked.fine ? 'ok' : 'warn',
    name: m.check_whole(),
    about:
      checked === null
        ? m.check_never()
        : m.check_checkedAt({ at: moment(Date.parse(checked.at)) }),
    says: checked === null ? '' : checked.fine ? m.check_fine() : m.check_wrong(),
    note: checked?.fine === false ? m.note_whole() : null,
  })
  const checks: readonly Check[] =
    data === undefined
      ? []
      : [
          uncountedOf(data),
          sinceOf(since.data, since.isFetching),
          ...(data.previous === null
            ? []
            : [
                {
                  kind: 'previous' as const,
                  state: 'info' as const,
                  name: m.check_previous({ name: data.previous.name }),
                  about: movedWord(data.previous),
                  says: figure(data.previous.people),
                  note: null,
                },
              ]),
          tiesOf(data, publication.audience.ranks.length > 0),
          rulesOf(since.data, since.isFetching),
          whole(data.checked),
        ]
  return {
    read,
    since,
    checks,
    /** how many are worth a look */
    warnings: checks.filter(({ state }) => state === 'warn').length,
  }
}

export type Checks = ReturnType<typeof useChecks>
