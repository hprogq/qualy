import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '../batch/when.ts'
import { ActMark } from '../claims/ActMark.tsx'
import { type ActivityItem, actOf, addedTo } from '../claims/activity.ts'
import { ClaimName } from '../claims/ClaimName.tsx'
import { type AskAgain, Unreadable } from './Unreadable.tsx'
import * as m from '#messages'

// What happened lately, under what waits: the results a participant has had,
// and what a reviewer has decided. A few lines each, and the way to the rest.

const styles = stylex.create({
  part: { minWidth: 0, paddingInline: { default: 0, [breakpoints.phone]: layout.pageGutter } },
  head: {
    display: 'flex',
    minHeight: { default: 30, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 12,
  },
  title: {
    margin: 0,
    fontSize: { default: 16, [breakpoints.phone]: 17 },
    lineHeight: '24px',
    fontWeight: 600,
  },
  about: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 7,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: tokens.danger },
  tail: { marginInlineStart: 'auto' },
  rows: { marginBlockStart: 4 },
  row: {
    boxSizing: 'border-box',
    display: 'flex',
    width: 'calc(100% + 24px)',
    minHeight: 54,
    marginInline: -12,
    alignItems: 'flex-start',
    gap: { default: 14, [breakpoints.phone]: 12 },
    paddingBlock: { default: 6, [breakpoints.phone]: 8 },
    paddingInline: 12,
    borderRadius: 9,
    textAlign: 'start',
  },
  live: {
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  mark: { marginBlockStart: 2 },
  words: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  name: {
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    fontWeight: 500,
  },
  unread: { fontWeight: 600 },
  who: { marginInlineEnd: 9, fontWeight: 500 },
  what: { fontWeight: 400 },
  says: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    overflow: 'hidden',
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: { default: '19px', [breakpoints.phone]: '21px' },
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
    textWrap: 'pretty',
  },
  at: {
    flexShrink: 0,
    fontSize: 13,
    lineHeight: '22px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  more: {
    display: 'inline-flex',
    minHeight: { default: 32, [breakpoints.phone]: 44 },
    alignItems: 'center',
    marginBlockStart: 6,
    padding: 0,
    fontSize: 13.5,
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 22%, transparent)`,
    textUnderlineOffset: 4,
    outline: 'none',
    borderRadius: tokens.radiusSm,
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  none: { margin: 0, paddingBlock: 10, fontSize: 14, color: tokens.mutedForeground },
  bones: { display: 'flex', flexDirection: 'column', gap: 24, paddingBlock: 14 },
})

const said = (what: string, more: string | null): string =>
  more === null ? what : m.desk_said({ what, more })

/** a part of the page under what waits: its name, what there is to say of it, and its lines */
export function DeskPart({
  title,
  about,
  tail,
  more,
  pending = false,
  failed = null,
  testId,
  children,
}: {
  title: string
  about?: ReactNode
  tail?: ReactNode
  /** the way to all of it */
  more?: { readonly label: string; readonly go: () => void } | undefined
  pending?: boolean
  /** its lines could not be read: nothing is said of how many there are */
  failed?: AskAgain | null
  testId: string
  children: ReactNode
}) {
  return (
    <section
      aria-label={title}
      aria-busy={pending || undefined}
      data-testid={testId}
      {...stylex.props(styles.part)}
    >
      <div {...stylex.props(styles.head)}>
        <h2 {...stylex.props(styles.title)}>{title}</h2>
        {about !== undefined && <span {...stylex.props(styles.about)}>{about}</span>}
        {tail !== undefined && <span {...stylex.props(styles.tail)}>{tail}</span>}
      </div>
      {pending ? (
        <div {...stylex.props(styles.bones)}>
          <Skeleton height={16} width="58%" />
          <Skeleton height={16} width="44%" />
          <Skeleton height={16} width="52%" />
        </div>
      ) : failed !== null ? (
        <Unreadable says={m.desk_unreadable()} again={failed} />
      ) : (
        children
      )}
      {more !== undefined && !pending && failed === null && (
        <button type="button" onClick={more.go} {...stylex.props(styles.more)}>
          {more.label}
        </button>
      )}
    </section>
  )
}

/** how many results nobody has opened, beside the name of the part that lists them */
export function UnreadCount({ many }: { many: number }) {
  return (
    <>
      <span aria-hidden {...stylex.props(styles.dot)} />
      {m.desk_unread({ count: many })}
    </>
  )
}

/** the latest that became of the reader's claims, one line a claim */
export function News({
  rows,
  unread,
  worthOf,
  onOpen,
}: {
  rows: readonly ActivityItem[]
  unread: ReadonlySet<string>
  worthOf: (entryId: string) => string | null | undefined
  onOpen: (entryId: string) => void
}) {
  const when = useWhen()
  const listed = useList()
  return (
    <div {...stylex.props(styles.rows)}>
      {rows.map((row) => {
        const { mark, what } = actOf(row)
        const fresh = unread.has(row.entryId)
        return (
          <button
            key={row.id}
            type="button"
            data-kind={row.kind}
            data-claim={row.entryId}
            data-unread={fresh || undefined}
            onClick={() => onOpen(row.entryId)}
            {...stylex.props(styles.row, styles.live)}
          >
            <span {...stylex.props(styles.mark)}>
              <ActMark mark={mark} />
            </span>
            <span {...stylex.props(styles.words)}>
              <span {...stylex.props(styles.name, fresh && styles.unread)}>
                <ClaimName name={row.name} question={row.itemTitle} fresh={fresh} short wraps />
              </span>
              <span {...stylex.props(styles.says)}>
                {said(
                  what,
                  addedTo(row, { listed, moment: when.moment, worth: worthOf(row.entryId) }),
                )}
              </span>
            </span>
            <time dateTime={row.at} {...stylex.props(styles.at)}>
              {when.moment(Date.parse(row.at))}
            </time>
          </button>
        )
      })}
    </div>
  )
}

/** what the reader decided lately about other people's claims */
export function Judged({
  rows,
  now,
  onOpen,
}: {
  rows: readonly ActivityItem[]
  now: number
  onOpen: (instanceId: string) => void
}) {
  const when = useWhen()
  const listed = useList()
  const today = when.day(now)
  if (rows.length === 0) return <p {...stylex.props(styles.none)}>{m.desk_judgedNone()}</p>
  return (
    <div {...stylex.props(styles.rows)}>
      {rows.map((row) => {
        const { mark, what } = actOf(row)
        const at = Date.parse(row.at)
        const door = row.instanceId
        const inside = (
          <>
            <span {...stylex.props(styles.mark)}>
              <ActMark mark={mark} />
            </span>
            <span {...stylex.props(styles.words)}>
              <span {...stylex.props(styles.name, styles.what)}>
                {row.subjectName !== null && (
                  <span {...stylex.props(styles.who)}>{row.subjectName}</span>
                )}
                <ClaimName
                  name={row.name}
                  question={row.itemTitle}
                  short
                  wraps
                  xstyle={INLINE.flow}
                />
              </span>
              <span {...stylex.props(styles.says)}>
                {said(what, addedTo(row, { listed, moment: when.moment }))}
              </span>
            </span>
            <time dateTime={row.at} {...stylex.props(styles.at)}>
              {when.day(at) === today ? when.time(at) : when.moment(at)}
            </time>
          </>
        )
        // the way back into a round is only offered while it is still theirs to open
        return door === null ? (
          <div key={row.id} data-kind={row.kind} {...stylex.props(styles.row)}>
            {inside}
          </div>
        ) : (
          <button
            key={row.id}
            type="button"
            data-kind={row.kind}
            data-instance={door}
            onClick={() => onOpen(door)}
            {...stylex.props(styles.row, styles.live)}
          >
            {inside}
          </button>
        )
      })}
    </div>
  )
}

const INLINE = stylex.create({ flow: { display: 'inline' } })
