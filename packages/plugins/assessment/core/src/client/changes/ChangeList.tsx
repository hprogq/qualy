import type { MouseEvent } from 'react'
import * as stylex from '@stylexjs/stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useLoadFailure } from '@qualy/web-runtime'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { waveAt, Words } from '@qualy/ui/outline'
import { Marked } from '@qualy/web-table/marked'
import { useWhen } from '@qualy/web-runtime/when'
import * as m from '#messages'

// What was changed, latest first: when, what from and to what, and by whom.
// The settings of a round, its stages and its questions are each told in one
// of these; where it may be one of many things that was changed, that is named
// and a press away.

const styles = stylex.create({
  row: {
    display: 'grid',
    gridTemplateColumns: {
      default: '152px minmax(0, 1fr) minmax(72px, auto)',
      [breakpoints.phone]: 'minmax(0, 1fr) auto',
    },
    columnGap: { default: 18, [breakpoints.phone]: 10 },
    paddingBlock: { default: 14, [breakpoints.phone]: 12 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '22px',
  },
  when: {
    gridColumnStart: { default: 1, [breakpoints.phone]: 2 },
    gridRowStart: 1,
    fontSize: { default: 14, [breakpoints.phone]: 13 },
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  said: {
    gridColumnStart: { default: 2, [breakpoints.phone]: 1 },
    gridColumnEnd: { default: 'auto', [breakpoints.phone]: 'span 1' },
    gridRowStart: 1,
    minWidth: 0,
  },
  what: { fontWeight: 600 },
  subject: { marginInlineStart: 10, overflowWrap: 'anywhere' },
  opens: {
    borderRadius: 5,
    textAlign: 'start',
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 28%, transparent)`,
    textUnderlineOffset: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  note: { marginInlineStart: 10, fontSize: 13, color: tokens.mutedForeground },
  none: {
    paddingBlock: 48,
    textAlign: 'center',
    fontSize: 14,
    color: tokens.mutedForeground,
  },
  line: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 12,
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
  },
  change: { display: 'inline-flex', flexWrap: 'wrap', columnGap: 7 },
  was: { color: tokens.mutedForeground },
  arrow: { color: tokens.mutedForeground },
  is: { color: tokens.foreground },
  who: {
    gridColumnStart: { default: 3, [breakpoints.phone]: 1 },
    gridColumnEnd: { default: 'auto', [breakpoints.phone]: 'span 2' },
    gridRowStart: { default: 1, [breakpoints.phone]: 2 },
    fontSize: { default: 14, [breakpoints.phone]: 13 },
    textAlign: { default: 'end', [breakpoints.phone]: 'start' },
    color: tokens.mutedForeground,
  },
  more: { display: 'flex', justifyContent: 'center', paddingBlockStart: 14 },
  waits: { maskImage: 'linear-gradient(to bottom, #000 45%, transparent 98%)' },
})

/** one thing that is different, with what it was where that can be said */
export interface ChangeLine {
  readonly name: string
  readonly from?: string | undefined
  readonly to?: string | undefined
}

export interface Change {
  readonly id: string
  readonly at: string
  readonly what: string
  /** which one it was done to, where it may be one of many */
  readonly subject?: {
    readonly name: string
    /** a few words after its name */
    readonly note?: string
    readonly onPress?: (event: MouseEvent<HTMLElement>) => void
  }
  readonly lines: readonly ChangeLine[]
  /** why, where the act had to be explained */
  readonly reason: string | null
  /** null for what nobody did: the clock, or the system */
  readonly by: string | null
  /** which kind of act it is */
  readonly kind: string
}

/** as an infinite query answers it */
interface Read {
  readonly isPending: boolean
  readonly isError: boolean
  readonly isFetching: boolean
  readonly error: unknown
  readonly refetch: () => unknown
  readonly hasNextPage: boolean
  readonly isFetchingNextPage: boolean
  readonly fetchNextPage: () => unknown
}

export function ChangeList({
  read,
  changes,
  testId,
  sought = '',
  none,
}: {
  read: Read
  changes: readonly Change[]
  testId: string
  /** the words they were looked through for */
  sought?: string
  /** what is said where there is none of them */
  none?: string
}) {
  const failures = useLoadFailure()
  const { moment } = useWhen()
  return (
    <AsyncSection
      pending={read.isPending}
      error={read.isError && changes.length === 0 ? failures.of(read.error) : null}
      retrying={read.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void read.refetch()}
      skeleton={<ChangesWait />}
    >
      {changes.length === 0 && none !== undefined && (
        <p role="status" {...stylex.props(styles.none)}>
          {none}
        </p>
      )}
      {changes.map(({ id, at, what, subject, lines, reason, by, kind }) => (
        <div
          key={id}
          data-testid={testId}
          data-enters=""
          data-act={kind}
          {...stylex.props(styles.row)}
        >
          <time dateTime={at} {...stylex.props(styles.when)}>
            {moment(Date.parse(at))}
          </time>
          <div {...stylex.props(styles.said)}>
            <span {...stylex.props(styles.what)}>{what}</span>
            {subject !== undefined && (
              <>
                {subject.onPress === undefined ? (
                  <span {...stylex.props(styles.subject)}>
                    <Marked text={subject.name} sought={sought} />
                  </span>
                ) : (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={subject.onPress}
                    {...stylex.props(styles.subject, styles.opens)}
                  >
                    <Marked text={subject.name} sought={sought} />
                  </button>
                )}
                {subject.note !== undefined && (
                  <span {...stylex.props(styles.note)}>{subject.note}</span>
                )}
              </>
            )}
            {lines.map((line, index) => (
              <span key={index} {...stylex.props(styles.line)}>
                {line.name}
                {line.to !== undefined && (
                  <span {...stylex.props(styles.change)}>
                    {line.from !== undefined && (
                      <>
                        <span {...stylex.props(styles.was)}>{line.from}</span>
                        <span aria-hidden {...stylex.props(styles.arrow)}>
                          →
                        </span>
                      </>
                    )}
                    <span {...stylex.props(styles.is)}>{line.to}</span>
                  </span>
                )}
              </span>
            ))}
            {reason !== null && (
              <span {...stylex.props(styles.line)}>{m.settings_changeWhy({ reason })}</span>
            )}
          </div>
          <span {...stylex.props(styles.who)}>{by ?? m.settings_changeNobody()}</span>
        </div>
      ))}
      {read.hasNextPage && (
        <div {...stylex.props(styles.more)}>
          <Button
            variant="ghost"
            size="sm"
            disabled={read.isFetchingNextPage}
            onClick={() => void read.fetchNextPage()}
          >
            {m.settings_changeMore()}
          </Button>
        </div>
      )}
    </AsyncSection>
  )
}

/** the same before they are here, every other with a line under what was done */
function ChangesWait() {
  return (
    <div aria-hidden {...stylex.props(styles.waits)}>
      {[96, 132, 84, 116, 104, 88].map((width, at) => (
        <div key={at} {...stylex.props(styles.row, waveAt(at))}>
          <span {...stylex.props(styles.when)}>
            <Words w={112} />
          </span>
          <div {...stylex.props(styles.said)}>
            <Words w={width} />
            {at % 2 === 0 && <Words w={width * 1.8} h={9} xstyle={styles.line} />}
          </div>
          <span {...stylex.props(styles.who)}>
            <Words w={40} end />
          </span>
        </div>
      ))}
    </div>
  )
}
