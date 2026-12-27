import * as stylex from '@stylexjs/stylex'
import { AsidePart, FactList, FolioAside } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { Words } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink } from '@qualy/web-runtime'
import { useWhen } from '@qualy/web-runtime/when'
import { DayBars, DayBarsWait } from '@qualy/web-table/day-bars'
import { type Activity, type Door, type DoorDetail, triedOf } from './doors.ts'
import { signInReasonWords } from './refusal-words.ts'
import * as m from '#messages'

// How a door is used, beside what it is told: how often people came in through
// it lately and what the failures were for, and what it holds open now.

const styles = stylex.create({
  figures: { display: 'flex', gap: 26, margin: 0, marginBlockEnd: 14 },
  one: { display: 'flex', flexDirection: 'column-reverse' },
  figure: {
    margin: 0,
    fontSize: 20,
    lineHeight: '26px',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  what: { fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  due: { color: tokens.warningForeground },
  quiet: { color: tokens.mutedForeground },
  reasons: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    columnGap: 12,
    rowGap: 6,
    margin: 0,
    fontSize: 14,
  },
  reason: { display: 'contents' },
  reasonName: { color: tokens.surfaceMutedForeground },
  times: { margin: 0, fontVariantNumeric: 'tabular-nums' },
})

function Figure({ of, what, due = false }: { of: number; what: string; due?: boolean }) {
  return (
    <div {...stylex.props(styles.one)}>
      <dt {...stylex.props(styles.what)}>{what}</dt>
      <dd {...stylex.props(styles.figure, due && of > 0 && styles.due)}>
        {m.figure({ count: of })}
      </dd>
    </div>
  )
}

/** how often it was used, before it has been counted */
export function UsageWaits() {
  return (
    <>
      <dl {...stylex.props(styles.figures)}>
        {[m.doors_succeeded(), m.doors_people(), m.doors_failed()].map((what) => (
          <div key={what} {...stylex.props(styles.one)}>
            <dt {...stylex.props(styles.what)}>{what}</dt>
            <dd {...stylex.props(styles.figure)}>
              <Words w={28} h={13} />
            </dd>
          </div>
        ))}
      </dl>
      <DayBarsWait height={60} />
    </>
  )
}

export function DoorAside({
  door,
  detail,
  activity,
}: {
  door: Door
  detail: DoorDetail | undefined
  /** undefined while it is read; null where it could not be */
  activity: Activity | undefined | null
}) {
  const when = useWhen()
  const mine = activity?.doors.find((one) => one.providerId === door.id)
  const succeeded = (mine?.days ?? []).reduce((sum, day) => sum + day.succeeded, 0)
  const failed = (mine?.days ?? []).reduce((sum, day) => sum + day.failed, 0)
  return (
    <FolioAside label={m.doors_usage()}>
      {activity !== null && (
        <AsidePart
          first
          name={m.doors_lately()}
          {...(triedOf(mine) === 0
            ? {}
            : {
                tools: (
                  <PageLink
                    page="audit/events"
                    search={{ view: 'sign-ins', f: JSON.stringify({ door: [door.id] }) }}
                    unavailable={null}
                    className={stylex.props(linkStyles.link).className}
                  >
                    {m.doors_records()}
                  </PageLink>
                ),
              })}
        >
          {activity === undefined ? (
            <UsageWaits />
          ) : mine === undefined ? (
            <span {...stylex.props(styles.quiet)}>{m.doors_noSignIns()}</span>
          ) : (
            <>
              <dl data-testid="door-figures" {...stylex.props(styles.figures)}>
                <Figure of={succeeded} what={m.doors_succeeded()} />
                <Figure of={mine.people} what={m.doors_people()} />
                <Figure of={failed} what={m.doors_failed()} due />
              </dl>
              <DayBars
                height={60}
                starts={activity.starts}
                days={mine.days.map((day) => ({
                  many: day.succeeded + day.failed,
                  failed: day.failed,
                }))}
                says={(day) =>
                  day.failed > 0
                    ? m.doors_onDayFailed({ count: day.many, failed: day.failed })
                    : m.doors_onDay({ count: day.many })
                }
              />
            </>
          )}
        </AsidePart>
      )}
      {mine !== undefined && mine.reasons.length > 0 && (
        <AsidePart name={m.doors_reasons()}>
          <dl {...stylex.props(styles.reasons)}>
            {mine.reasons.map(({ reason, times }) => (
              <div key={reason} {...stylex.props(styles.reason)}>
                <dt {...stylex.props(styles.reasonName)}>{signInReasonWords(reason)}</dt>
                <dd {...stylex.props(styles.times)}>{m.doors_times({ count: times })}</dd>
              </div>
            ))}
          </dl>
        </AsidePart>
      )}
      <AsidePart {...(activity === null ? { first: true } : {})} name={m.doors_standing()}>
        <FactList
          of={[
            detail !== undefined &&
              detail.usage.bindings > 0 && [
                door.isSystem ? m.doors_withPassword() : m.doors_bound(),
                m.doors_peopleCount({ count: detail.usage.bindings }),
              ],
            detail !== undefined && [
              m.doors_sessions(),
              m.doors_sessionCount({ count: detail.usage.sessions }),
            ],
            [m.doors_code(), door.code],
            [m.types_createdAt(), when.day(Date.parse(door.createdAt))],
          ]}
        />
      </AsidePart>
    </FolioAside>
  )
}
