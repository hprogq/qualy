import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Screen } from '@qualy/ui/screen'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ChevronRightIcon, PlusIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Seek } from '@qualy/web-table/seek'
import * as m from '#messages'

// Formulas in the hand, one's own or the ones others offer: a line to each, and
// the formula itself a press away.

const styles = stylex.create({
  screen: { display: 'flex', flexDirection: 'column', flexGrow: 1, minWidth: 0 },
  page: { display: 'flex', flexDirection: 'column', gap: 14, paddingBlockEnd: 24 },
  card: {
    margin: 0,
    padding: 0,
    borderRadius: 14,
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px color-mix(in srgb, ${tokens.foreground} 11%, ${tokens.background})`,
    overflow: 'hidden',
    listStyle: 'none',
  },
  line: {
    display: 'flex',
    minHeight: 70,
    alignItems: 'center',
    gap: 14,
    marginInlineStart: 16,
    paddingBlock: 11,
    paddingInlineEnd: 16,
    borderTopWidth: { default: 1, [stylex.when.ancestor(':first-child')]: 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    color: 'inherit',
    textDecoration: 'none',
    outline: 'none',
  },
  key: {
    boxSizing: 'border-box',
    width: 'calc(100% - 16px)',
    borderInlineWidth: 0,
    borderBlockEndWidth: 0,
    paddingInlineStart: 0,
    backgroundColor: 'transparent',
    font: 'inherit',
    textAlign: 'start',
  },
  words: { minWidth: 0, flexGrow: 1 },
  head: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 8 },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 16,
    lineHeight: '24px',
    fontWeight: 600,
  },
  about: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
    lineHeight: '21px',
    color: tokens.mutedForeground,
  },
  onward: { flexShrink: 0, color: tokens.mutedForeground },
})

export interface PhoneLine {
  readonly id: string
  readonly name: string
  readonly about: string | null
  /** a word on how it stands, beside its name */
  readonly tag?: ReactNode
  /** whose it is, at the end of the line under the name */
  readonly aside?: string | null
}

export function ListPhone({
  title,
  titleRef,
  testId,
  rows,
  onOpen,
  linkOf,
  search,
  onSearch,
  onNew,
  empty,
  pages,
}: {
  readonly title: string
  readonly titleRef: (node: HTMLElement | null) => void
  readonly testId: { readonly list: string; readonly row: string }
  readonly rows: readonly PhoneLine[]
  /** shows one on this page */
  readonly onOpen?: (id: string) => void
  /** or leads to a page of its own */
  readonly linkOf?: (id: string, children: ReactNode, className: string) => ReactNode
  readonly search: string
  readonly onSearch: (search: string) => void
  readonly onNew?: (() => void) | undefined
  /** what stands in the place of a list with nothing in it, or on its way */
  readonly empty: ReactNode
  /** the way to the rest of a long list */
  readonly pages?: ReactNode
}) {
  return (
    <div {...stylex.props(styles.screen)}>
      <Screen
        title={title}
        titleRef={titleRef}
        actions={
          onNew === undefined ? undefined : (
            <Button aria-label={m.list_new()} onClick={onNew} size="icon">
              <PlusIcon />
            </Button>
          )
        }
      >
        <div {...stylex.props(styles.page)}>
          <Seek whole label={m.list_search()} sought={search} onSeek={onSearch} />
          {rows.length === 0 ? (
            empty
          ) : (
            <ul data-testid={testId.list} {...stylex.props(styles.card)}>
              {rows.map(({ id, name, about, tag, aside }) => {
                const line = (
                  <>
                    <span {...stylex.props(styles.words)}>
                      <span {...stylex.props(styles.head)}>
                        <span {...stylex.props(styles.name)}>{name}</span>
                        {tag}
                      </span>
                      <span {...stylex.props(styles.about)}>
                        {aside === undefined || aside === null
                          ? (about ?? m.editor_descriptionNone())
                          : [aside, ...(about === null ? [] : [about])].join(m.words_and())}
                      </span>
                    </span>
                    <ChevronRightIcon size={16} aria-hidden {...stylex.props(styles.onward)} />
                  </>
                )
                return (
                  <li key={id} data-testid={testId.row} {...stylex.props(stylex.defaultMarker())}>
                    {linkOf === undefined ? (
                      <button
                        type="button"
                        onClick={() => onOpen?.(id)}
                        {...stylex.props(styles.line, styles.key)}
                      >
                        {line}
                      </button>
                    ) : (
                      linkOf(id, line, stylex.props(styles.line).className ?? '')
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {pages}
        </div>
      </Screen>
    </div>
  )
}
