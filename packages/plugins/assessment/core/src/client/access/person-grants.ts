import { CODES, type StaffCode } from './words.ts'
import type { HoldingDto, PersonDto } from './dto.ts'

// Everything somebody holds, gathered into columns: what was given at once,
// the organization's first, then what this round added; and for every
// capability what each column has of it and what it comes to here.

export type CellMark = 'held' | 'temporary' | 'offered' | 'refused' | null
/** what a capability comes to for them in this round */
export type Outcome = 'on' | 'off' | 'offered' | 'refused' | 'none'

export interface GrantColumn {
  readonly key: string
  readonly roleName: string
  readonly temporary: boolean
  readonly holdings: readonly HoldingDto[]
  readonly until: string | null
  /** nothing of it was taken yet */
  readonly offered: boolean
  readonly marks: ReadonlyMap<StaffCode, CellMark>
}

const standsHere = ({ codes }: HoldingDto) => codes.some(({ standing }) => standing !== 'lost')

export const columnsOf = (holdings: readonly HoldingDto[]): readonly GrantColumn[] => {
  const groups = new Map<string, HoldingDto[]>()
  const live = holdings.filter(standsHere)
  const ordered = [
    ...live.filter(({ origin }) => origin === 'inherited'),
    ...live.filter(({ origin }) => origin === 'explicit'),
  ]
  for (const one of ordered) {
    const offered = one.codes.every(({ standing }) => standing !== 'held')
    const key = [
      one.roleId,
      one.origin,
      one.until ?? '',
      String(offered),
      one.origin === 'explicit' ? one.granted.at : '',
    ].join('/')
    const known = groups.get(key)
    if (known === undefined) groups.set(key, [one])
    else known.push(one)
  }
  return [...groups].map(([key, all]) => {
    const [first] = all as [HoldingDto]
    const temporary = first.origin === 'explicit'
    const has = (code: StaffCode, standing: string) =>
      all.some(({ codes }) => codes.some((one) => one.code === code && one.standing === standing))
    return {
      key,
      roleName: first.roleName,
      temporary,
      holdings: all,
      until: first.until,
      offered: first.codes.every(({ standing }) => standing !== 'held'),
      marks: new Map(
        CODES.map((code): [StaffCode, CellMark] => [
          code,
          has(code, 'held')
            ? temporary
              ? 'temporary'
              : 'held'
            : has(code, 'offered')
              ? 'offered'
              : has(code, 'refused')
                ? 'refused'
                : null,
        ]),
      ),
    }
  })
}

export const outcomeOf = (
  { holdings, off }: Pick<PersonDto, 'holdings' | 'off'>,
  code: StaffCode,
): Outcome => {
  const stands = new Set(
    holdings.flatMap(({ codes }) =>
      codes.flatMap((one) => (one.code === code ? [one.standing] : [])),
    ),
  )
  if (off.some((one) => one.code === code)) return 'off'
  return stands.has('held')
    ? 'on'
    : stands.has('offered')
      ? 'offered'
      : stands.has('refused')
        ? 'refused'
        : 'none'
}
