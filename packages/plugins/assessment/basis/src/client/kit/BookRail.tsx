import { Fragment, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon, type LucideIcon, PencilIcon } from 'lucide-react'
import type { NamespacedId } from '@qualy/ui-contract'
import { IconKey } from '@qualy/ui/icon-key'
import { RailEntry, RailFold, RailList } from '@qualy/ui/rail'
import { rail as at } from '@qualy/ui/rail/widths.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink } from '@qualy/web-runtime'
import * as m from '#messages'

// The rail of one thing the library keeps: the way back to the others, what
// it is called and how it stands, everything there is of it, and what is
// written of it besides.

const styles = stylex.create({
  head: { flexShrink: 0, paddingBlockStart: 8 },
  back: {
    display: 'inline-flex',
    boxSizing: 'border-box',
    height: { default: 30, [at.slim]: 52 },
    width: { default: 'auto', [at.slim]: 'calc(100% - 16px)' },
    flexDirection: { default: 'row', [at.slim]: 'column' },
    alignItems: 'center',
    justifyContent: 'center',
    gap: { default: 7, [at.slim]: 5 },
    marginInlineStart: { default: 16, [at.slim]: 8 },
    paddingInline: 7,
    borderRadius: 8,
    fontSize: { default: 13, [at.slim]: 11.5 },
    lineHeight: { default: '20px', [at.slim]: '14px' },
    whiteSpace: 'nowrap',
    textDecoration: 'none',
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  backIcon: {
    width: { default: 14, [at.slim]: 18 },
    height: { default: 14, [at.slim]: 18 },
    flexShrink: 0,
  },
  named: { display: { default: 'block', [at.slim]: 'none' } },
  nameLine: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'flex-start',
    gap: 2,
    paddingBlockStart: 3,
    paddingInline: '24px 10px',
  },
  name: {
    minWidth: 0,
    margin: 0,
    fontSize: 16,
    lineHeight: '24px',
    fontWeight: 600,
    letterSpacing: '-0.005em',
    textWrap: 'pretty',
    overflowWrap: 'anywhere',
  },
  pencil: { width: 26, height: 24, flexShrink: 0 },
  state: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    margin: 0,
    paddingBlock: '2px 15px',
    paddingInline: '24px 12px',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  dot: {
    width: 7,
    height: 7,
    flexShrink: 0,
    borderRadius: 4,
    backgroundColor: marks.past,
  },
  dotOk: { backgroundColor: marks.settled },
  dotDue: { backgroundColor: marks.due },
  icon: { width: '100%', height: '100%' },
  count: { paddingInlineEnd: 6, fontSize: 13, color: tokens.mutedForeground },
  countDue: {
    minWidth: 20,
    boxSizing: 'border-box',
    marginInlineEnd: 2,
    paddingInline: 6,
    borderRadius: 10,
    fontSize: 12,
    lineHeight: '20px',
    fontWeight: 600,
    textAlign: 'center',
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 22%, ${tokens.surface})`,
  },
  facts: {
    display: { default: 'grid', [at.slim]: 'none' },
    gridTemplateColumns: 'max-content minmax(0, 1fr)',
    columnGap: 12,
    rowGap: 6,
    margin: 0,
    marginBlockStart: 18,
    paddingInline: '24px 14px',
    fontSize: 13,
    lineHeight: '19px',
  },
  fact: { display: 'contents' },
  what: { color: tokens.mutedForeground },
  value: { margin: 0, overflowWrap: 'anywhere' },
})

/** one part of it, and how much there is of that */
export interface BookEntry<Id extends string> {
  readonly id: Id
  readonly label: string
  readonly icon: LucideIcon
  readonly count?: number | undefined
  /** the count is of things somebody still has to do */
  readonly due?: boolean
}

export function BookRail<Id extends string>({
  back,
  name,
  state,
  tone,
  entries,
  chosen,
  under,
  facts,
  details,
  testId,
  onPick,
  children,
}: {
  /** the list it is of */
  readonly back: { readonly page: NamespacedId; readonly label: string }
  readonly name: string
  readonly state: string
  readonly tone?: 'ok' | 'due' | undefined
  readonly entries: readonly BookEntry<Id>[]
  readonly chosen: Id
  /** what stands under one of the entries */
  readonly under?: (id: Id) => ReactNode
  readonly facts: readonly (readonly [string, ReactNode])[]
  /** changes what is written of it; missing where that may not be */
  readonly details?: { readonly label: string; readonly onOpen: () => void } | undefined
  /** of how it stands */
  readonly testId: string
  readonly onPick: (id: Id) => void
  /** what stands under all of its parts */
  readonly children?: ReactNode
}) {
  const icon = stylex.props(styles.icon)
  return (
    <>
      <div {...stylex.props(styles.head)}>
        <PageLink page={back.page} className={stylex.props(styles.back).className}>
          <ArrowLeftIcon aria-hidden {...stylex.props(styles.backIcon)} />
          {back.label}
        </PageLink>
        <div {...stylex.props(styles.named)}>
          <div {...stylex.props(styles.nameLine)}>
            <h1 {...stylex.props(styles.name)}>{name}</h1>
            {details !== undefined && (
              <IconKey label={details.label} onClick={details.onOpen} xstyle={styles.pencil}>
                <PencilIcon size={14} aria-hidden />
              </IconKey>
            )}
          </div>
          <p role="status" data-testid={testId} {...stylex.props(styles.state)}>
            <span
              aria-hidden
              {...stylex.props(
                styles.dot,
                tone === 'ok' && styles.dotOk,
                tone === 'due' && styles.dotDue,
              )}
            />
            {state}
          </p>
        </div>
      </div>
      <RailList label={name}>
        {entries.map(({ id, label, icon: Icon, count, due = false }) => (
          <Fragment key={id}>
            <RailEntry
              id={id}
              icon={<Icon {...icon} />}
              label={label}
              chosen={id === chosen}
              rides={due}
              onPick={() => onPick(id)}
              {...(count === undefined
                ? {}
                : {
                    end: (
                      <span {...stylex.props(due ? styles.countDue : styles.count)}>
                        {m.rail_many({ count })}
                      </span>
                    ),
                  })}
            />
            {under?.(id)}
          </Fragment>
        ))}
      </RailList>
      {children}
      <dl {...stylex.props(styles.facts)}>
        {facts.map(([what, value]) => (
          <div key={what} {...stylex.props(styles.fact)}>
            <dt {...stylex.props(styles.what)}>{what}</dt>
            <dd {...stylex.props(styles.value)}>{value}</dd>
          </div>
        ))}
      </dl>
      <RailFold preference="workbench-rail-folded" label={m.rail_fold()} />
    </>
  )
}
