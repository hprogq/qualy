import { useWhen } from '@qualy/web-runtime/when'
import type { ActDto } from './dto.ts'
import { ACT_WORD, codeNames, unitWord } from './words.ts'
import * as m from '#messages'

// One act on the staff in words: what was done, to how many, what it was
// about, and what was said of it.

export interface ActSaid {
  readonly name: string
  /** how many people, where it was more than one */
  readonly many: string | null
  /** the role, where, and until when; or the capabilities it was about */
  readonly main: string
  /** whom it was about: the first of them by name */
  readonly who: string
  /** the same without their numbers, and until when: what is left to say where the rest is known */
  readonly brief: string
  readonly by: string
  readonly at: string
}

/** as many people as are named before it says how many there are */
const NAMED = 3

export const useActSaid = (): ((act: ActDto) => ActSaid) => {
  const when = useWhen()
  return (act) => {
    const { kind, parts } = act
    const roles = [
      ...new Set(parts.flatMap(({ roleName }) => (roleName === null ? [] : [roleName]))),
    ]
    const units = [
      ...new Set(parts.flatMap((part) => (part.roleName === null ? [] : [unitWord(part)]))),
    ]
    const ends = [...new Set(parts.map(({ until }) => until))]
    const gives = kind === 'appointed' || kind === 'extended' || kind === 'handed-over'
    const turns = kind === 'off' || kind === 'on'
    const until =
      gives && ends.length === 1
        ? ends[0] == null
          ? m.access_untilEnd()
          : m.access_endsAt({ at: when.until(Date.parse(ends[0])) })
        : null
    const main =
      kind === 'taken-on'
        ? [m.access_atCreation()]
        : turns
          ? codeNames([...new Set(parts.flatMap(({ codes }) => codes))])
          : [
              ...(roles.length === 1
                ? roles
                : roles.length > 1
                  ? [m.access_rolesMany({ count: roles.length })]
                  : []),
              ...(units.length === 1
                ? units
                : units.length > 1
                  ? [m.access_unitsNamed({ name: units[0]!, count: units.length })]
                  : []),
              ...(until === null ? [] : [until]),
              ...(kind === 'narrowed'
                ? [
                    codeNames([...new Set(parts.flatMap(({ codes }) => codes))]).join(
                      m.records_pause(),
                    ),
                  ]
                : []),
            ]
    const people = new Map(parts.map(({ person }) => [person.userId, person]))
    const names = [...people.values()]
    const named =
      act.many > NAMED
        ? m.access_namesMany({
            named: names
              .slice(0, NAMED)
              .map(({ name }) => name)
              .join(m.records_pause()),
            count: act.many,
          })
        : names.map(({ name }) => name).join(m.records_pause())
    return {
      name: ACT_WORD[kind](),
      many: act.many > 1 ? m.table_people({ count: act.many }) : null,
      main: main.join(turns ? m.records_pause() : m.records_comma()),
      who:
        act.many === 1
          ? [names[0]?.name ?? '', names[0]?.businessNo ?? ''].filter((one) => one !== '').join(' ')
          : named,
      brief: [named, until].filter((one) => one !== null).join(m.records_comma()),
      by: act.by ?? m.records_nobody(),
      at: when.moment(Date.parse(act.at)),
    }
  }
}
