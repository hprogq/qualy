import * as stylex from '@stylexjs/stylex'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { numbersListed } from '../roster/numbers-listed.ts'
import { DetailFace, type SheetFact } from '@qualy/ui/drawer'
import { useActSaid } from './act-words.ts'
import type { StaffGo } from './use-staff-go.ts'
import type { StaffOpened } from './use-open-staff.ts'
import type { Staff } from './use-staff.ts'
import { codeNames, unitWord } from './words.ts'
import { TrailOutline } from '../outline/FaceOutline.tsx'
import * as m from '#messages'

// One act on the staff with everybody it was about.

/** as many people as are listed of an act that was about more */
const SHOWN = 200

const styles = stylex.create({
  by: { fontWeight: 500 },
  note: {
    marginBlockStart: 9,
    marginBlockEnd: 2,
    paddingBlock: 12,
    paddingInline: 14,
    borderRadius: tokens.radiusLg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
  },
  noteName: { marginBlockStart: { default: 8, ':first-child': 0 }, fontWeight: 600 },
  noteSays: { fontSize: 13, overflowWrap: 'anywhere', textWrap: 'var(--q-tidy-wrap)' },
  one: {
    display: 'flex',
    boxSizing: 'border-box',
    width: 'calc(100% + 16px)',
    minHeight: { default: 42, [breakpoints.phone]: 52 },
    alignItems: 'center',
    gap: 10,
    marginInline: -8,
    paddingInline: 8,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceInset },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  name: { flexShrink: 0, fontWeight: 500 },
  number: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  where: {
    minWidth: 0,
    marginInlineStart: 'auto',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  rest: { margin: 0, paddingBlock: 12, fontSize: 13, color: tokens.mutedForeground },
  push: { flexGrow: 1 },
  key: {
    height: { default: 36, [breakpoints.phone]: 44 },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
  },
})

export function ActFace({
  work,
  opened,
  actId,
  go,
}: {
  work: Staff
  opened: StaffOpened
  actId: string
  go: StaffGo
}) {
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const when = useWhen()
  const said = useActSaid()
  const read = useQuery(
    query.assessment.getAccessAct.queryOptions({ params: { batchId: work.batch.id, actId } }),
  )
  const act =
    read.data?.act ??
    work.acts.data?.pages.flatMap(({ items }) => items).find(({ id }) => id === actId)
  const told = act === undefined ? null : said(act)
  const parts = read.data?.act.parts ?? []
  const roles = [...new Set((act?.parts ?? []).flatMap(({ roleName }) => roleName ?? []))]
  const units = [
    ...new Set((act?.parts ?? []).flatMap((one) => (one.roleName === null ? [] : [unitWord(one)]))),
  ]
  const codes = codeNames([...new Set((act?.parts ?? []).flatMap((one) => one.codes))])
  const ends = [...new Set((act?.parts ?? []).map(({ until }) => until))]
  const gives = act?.kind === 'appointed' || act?.kind === 'extended'
  const facts: readonly SheetFact[] =
    act === undefined
      ? []
      : [
          { name: m.people_headcount(), value: m.table_people({ count: act.many }) },
          ...(roles.length === 0
            ? []
            : [
                {
                  name: m.access_columnRole(),
                  value:
                    roles.length === 1 ? roles[0]! : m.access_rolesMany({ count: roles.length }),
                },
              ]),
          ...(units.length === 0
            ? []
            : [
                {
                  name: m.access_columnUnit(),
                  value:
                    units.length === 1
                      ? units[0]!
                      : m.access_unitsNamed({ name: units[0]!, count: units.length }),
                },
              ]),
          ...(gives && ends.length === 1
            ? [
                {
                  name: m.access_columnUntil(),
                  value:
                    ends[0] == null
                      ? m.access_untilEnd()
                      : m.access_endsAt({ at: when.until(Date.parse(ends[0])) }),
                },
              ]
            : []),
        ]
  const people = [...new Map(parts.map((part) => [part.person.userId, part])).values()]
  const numbers = numbersListed(people.flatMap(({ person }) => person.businessNo ?? []))
  return (
    <DetailFace
      id={actId}
      label={m.access_tabActs()}
      path={m.access_tabActs()}
      title={told?.name ?? m.access_tabActs()}
      ring={null}
      standing={
        told === null ? null : (
          <span {...stylex.props(styles.by)}>
            {told.by} {told.at}
          </span>
        )
      }
      facts={facts}
      place={null}
      walk={{ previous: '', next: '' }}
      main={{
        name: m.access_tabPeople(),
        content: (
          <AsyncSection
            pending={read.isPending && !read.isError}
            error={
              read.isError && read.data === undefined
                ? failures.of(read.error, { missing: ['ASSESSMENT_ACCESS_RECORD_NOT_FOUND'] })
                : null
            }
            retrying={read.isFetching}
            loadingLabel={commonMessages.state_loading()}
            retryLabel={commonMessages.action_retry()}
            onRetry={() => void read.refetch()}
            skeleton={<TrailOutline rows={4} />}
          >
            {(act?.note != null || codes.length > 0) && (
              <div {...stylex.props(styles.note)}>
                {codes.length > 0 && (
                  <>
                    <div {...stylex.props(styles.noteName)}>{m.access_columnPermissions()}</div>
                    <div {...stylex.props(styles.noteSays)}>{codes.join(m.records_pause())}</div>
                  </>
                )}
                {act?.note != null && (
                  <>
                    <div {...stylex.props(styles.noteName)}>{m.access_columnNote()}</div>
                    <div {...stylex.props(styles.noteSays)}>{act.note}</div>
                  </>
                )}
              </div>
            )}
            {people.slice(0, SHOWN).map((part) => (
              <button
                key={part.person.userId}
                type="button"
                data-person={part.person.userId}
                onClick={() => opened.open({ kind: 'person', id: part.person.userId })}
                {...stylex.props(styles.one)}
              >
                <span {...stylex.props(styles.name)}>{part.person.name}</span>
                <span {...stylex.props(styles.number)}>{part.person.businessNo}</span>
                <span {...stylex.props(styles.where)}>
                  {units.length > 1 && part.roleName !== null ? unitWord(part) : part.person.unit}
                </span>
              </button>
            ))}
            {people.length > SHOWN && (
              <p {...stylex.props(styles.rest)}>
                {m.access_firstPeople({ count: SHOWN, all: people.length })}
              </p>
            )}
          </AsyncSection>
        ),
      }}
      aside={null}
      footLabel="act-acts"
      foot={
        numbers.length === 0 ? undefined : (
          <>
            <span {...stylex.props(styles.push)} />
            <Button
              variant="outline"
              onClick={() => {
                go.update({
                  tab: '',
                  kind: '',
                  q: '',
                  page: '',
                  act: '',
                  no: numbers.join(','),
                })
              }}
              className={stylex.props(styles.key).className}
            >
              {m.access_inPeople()}
            </Button>
          </>
        )
      }
      onClose={opened.close}
    />
  )
}
