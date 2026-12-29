import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FolioRise } from '@qualy/ui/folio'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { aboutOf, type Entry } from '../entries.ts'
import * as m from '#messages'

const styles = stylex.create({
  list: { margin: 0, padding: 0, listStyle: 'none' },
  entry: {
    display: 'flex',
    boxSizing: 'border-box',
    width: 'calc(100% + 20px)',
    minHeight: 46,
    alignItems: 'baseline',
    gap: 12,
    marginInline: -10,
    paddingBlock: 11,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: 10,
    fontFamily: 'inherit',
    fontSize: 16,
    lineHeight: '24px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':active': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  heading: { fontWeight: 600 },
  here: {
    fontWeight: 600,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 6%, transparent)`,
  },
  number: { flexShrink: 0, color: tokens.mutedForeground },
  strong: { color: 'inherit' },
  about: { minWidth: 0, flexGrow: 1 },
  due: {
    width: 8,
    height: 8,
    flexShrink: 0,
    alignSelf: 'center',
    borderRadius: 4,
    backgroundColor: marks.due,
  },
})

/** what stands in a charter, by its headings and its articles, from below */
export function ContentsRise({
  open,
  entries,
  here,
  due,
  onGo,
  onClose,
}: {
  readonly open: boolean
  readonly entries: readonly Entry[]
  /** the one that is in sight */
  readonly here: string | null
  /** those in which something is left to look at */
  readonly due: ReadonlySet<string>
  readonly onGo: (uid: string) => void
  readonly onClose: () => void
}) {
  const lines = useMemo(
    () => entries.map(({ row, heading }) => ({ row, heading, about: aboutOf(row) })),
    [entries],
  )
  return (
    <FolioRise open={open} title={m.contents_title()} onClose={onClose}>
      <ul data-testid="hand-contents" {...stylex.props(styles.list)}>
        {lines.map(({ row: { uid, label }, heading, about }) => (
          <li key={uid}>
            <button
              type="button"
              aria-current={uid === here || undefined}
              ref={(line) => {
                // the one somebody is reading is in sight when the list comes up
                if (open && uid === here) line?.scrollIntoView({ block: 'center' })
              }}
              onClick={() => onGo(uid)}
              {...stylex.props(
                styles.entry,
                heading && styles.heading,
                uid === here && styles.here,
              )}
            >
              {label !== '' && (
                <span {...stylex.props(styles.number, (heading || uid === here) && styles.strong)}>
                  {label}
                </span>
              )}
              <span {...stylex.props(styles.about)}>{about}</span>
              {due.has(uid) && (
                <span role="img" aria-label={m.proof_due()} {...stylex.props(styles.due)} />
              )}
            </button>
          </li>
        ))}
      </ul>
    </FolioRise>
  )
}
