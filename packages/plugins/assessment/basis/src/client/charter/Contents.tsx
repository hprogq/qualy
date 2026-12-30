import { useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PencilIcon } from 'lucide-react'
import { IconKey } from '@qualy/ui/icon-key'
import { Input } from '@qualy/ui/input'
import { rail as at } from '@qualy/ui/rail/widths.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { generated } from '@qualy/ui/generated'
import { aboutOf, entriesOf } from './entries.ts'
import type { Row } from './text/state.ts'
import * as m from '#messages'

// What stands in a charter, by its headings and its articles: what each is
// about in a few words, and which of them has something to be looked at.

/** how tall a line is, and as much is kept in sight beyond the present one */
const LINE = 31

const styles = stylex.create({
  // it takes what the rail has left, and what is longer than that scrolls in it
  contents: {
    display: { default: 'flex', [at.slim]: 'none' },
    minHeight: 124,
    flexShrink: 1,
    flexDirection: 'column',
    marginBlockStart: 14,
    marginInlineEnd: 10,
    paddingBlockStart: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  lines: {
    minHeight: 0,
    paddingBlockEnd: 20,
    overflowY: 'auto',
    overscrollBehaviorY: 'contain',
    scrollbarWidth: 'thin',
  },
  head: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    paddingBlockEnd: 6,
    paddingInline: '24px 10px',
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  made: { marginInlineStart: 'auto', fontSize: 12 },
  seat: {
    position: 'relative',
    display: 'block',
    '--more': { default: 0, ':hover': 1, ':focus-within': 1 },
  },
  entry: {
    display: 'flex',
    width: 'calc(100% - 12px)',
    boxSizing: 'border-box',
    height: LINE,
    alignItems: 'center',
    gap: 9,
    marginInlineStart: 12,
    paddingBlock: 0,
    paddingInline: '12px 10px',
    borderWidth: 0,
    borderRadius: 8,
    fontSize: 13,
    lineHeight: '20px',
    textAlign: 'start',
    whiteSpace: 'nowrap',
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  chapter: { marginBlockStart: 5, fontWeight: 600, color: tokens.foreground },
  inner: { paddingInlineStart: 24 },
  on: {
    fontWeight: 600,
    color: tokens.foreground,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 6%, transparent)`,
  },
  number: (room: number) => ({
    width: room,
    flexShrink: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    color: tokens.mutedForeground,
  }),
  numberOn: { color: 'inherit' },
  name: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' },
  due: {
    width: 7,
    height: 7,
    flexShrink: 0,
    marginInlineStart: 'auto',
    borderRadius: 4,
    backgroundColor: marks.due,
  },
  pencil: {
    position: 'absolute',
    insetBlockStart: 3,
    insetInlineEnd: 5,
    width: 26,
    height: 25,
    opacity: 'var(--more)',
    backgroundColor: tokens.surface,
  },
  renames: { paddingInline: '20px 6px', paddingBlock: 1 },
})

const WIDE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\u3000-\u303f\uff00-\uffef]/u
/** as much room as a number takes in the weight of the one that is in sight */
const wide = (words: string) =>
  [...words].reduce((sum, letter) => sum + (WIDE.test(letter) ? 13 : 8.5), 2)

export function Contents({
  rows,
  here,
  due,
  onGo,
  onName,
}: {
  readonly rows: readonly Row[]
  /** the one that is in sight */
  readonly here: string | null
  /** those in which something is left to look at */
  readonly due: ReadonlySet<string>
  readonly onGo: (uid: string) => void
  /** gives an article another name in this list; missing where it may not have one */
  readonly onName?: ((uid: string, topic: string) => void) | undefined
}) {
  const [naming, setNaming] = useState<string | null>(null)
  const lines = useRef<HTMLDivElement>(null)
  // as the text goes by, the line that says where one is stays in sight
  useEffect(() => {
    const room = lines.current
    const line = room?.querySelector('[aria-current]')
    if (room === null || line == null) return
    const [within, at] = [room.getBoundingClientRect(), line.getBoundingClientRect()]
    if (at.top < within.top) room.scrollTop -= within.top - at.top + LINE
    else if (at.bottom > within.bottom) room.scrollTop += at.bottom - within.bottom + LINE
  }, [here])
  const entries = entriesOf(rows)
  if (entries.length < 2) return null
  const room = Math.min(
    78,
    Math.max(26, ...entries.flatMap(({ row, heading }) => (heading ? [] : [wide(row.label)]))),
  )
  return (
    <nav aria-label={m.contents_title()} {...stylex.props(styles.contents)}>
      <div {...stylex.props(styles.head)}>
        {m.contents_title()}
        {entries.some(({ row }) => row.topicDrafted) && (
          <span {...stylex.props(styles.made, generated.ink)}>{m.contents_made()}</span>
        )}
      </div>
      <div ref={lines} {...stylex.props(styles.lines)}>
        {entries.map(({ row, heading }) => {
          const { uid, label } = row
          const on = uid === here
          const about = aboutOf(row)
          if (naming === uid) {
            return (
              <form
                key={uid}
                {...stylex.props(styles.renames)}
                onSubmit={(event) => {
                  event.preventDefault()
                  setNaming(null)
                  onName?.(uid, String(new FormData(event.currentTarget).get('topic') ?? ''))
                }}
              >
                <Input
                  name="topic"
                  aria-label={m.contents_name({ label })}
                  defaultValue={row.topic}
                  maxLength={60}
                  autoFocus
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setNaming(null)
                  }}
                  onBlur={(event) => event.currentTarget.form?.requestSubmit()}
                />
              </form>
            )
          }
          return (
            <span key={uid} {...stylex.props(styles.seat)}>
              <button
                type="button"
                aria-current={on || undefined}
                data-testid="contents-entry"
                title={[label, about].filter((one) => one !== '').join(' ')}
                onClick={() => onGo(uid)}
                {...stylex.props(
                  styles.entry,
                  heading && styles.chapter,
                  heading && row.depth > 0 && styles.inner,
                  on && styles.on,
                )}
              >
                {label !== '' &&
                  (heading ? (
                    <span>{label}</span>
                  ) : (
                    <span {...stylex.props(styles.number(room), on && styles.numberOn)}>
                      {label}
                    </span>
                  ))}
                <span {...stylex.props(styles.name)}>{about}</span>
                {due.has(uid) && (
                  <span role="img" aria-label={m.proof_due()} {...stylex.props(styles.due)} />
                )}
              </button>
              {onName !== undefined && !heading && (row.topicDrafted || row.topic === '') && (
                <IconKey
                  label={m.contents_rename({ label })}
                  onClick={() => setNaming(uid)}
                  xstyle={styles.pencil}
                >
                  <PencilIcon size={13} aria-hidden />
                </IconKey>
              )}
            </span>
          )
        })}
      </div>
    </nav>
  )
}
