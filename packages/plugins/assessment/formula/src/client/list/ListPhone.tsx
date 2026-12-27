import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink } from '@qualy/web-runtime'
import { ChevronRightIcon, PlusIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { ListedFormula } from '../../api.ts'
import { LibraryScreen } from '../library/library.tsx'
import { LibrarySearch } from '../library/LibrarySearch.tsx'
import { StandingTag } from './standing.tsx'
import * as m from '#messages'

// One's formulas in the hand: a line to each, and the formula itself a press
// away.

const styles = stylex.create({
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

export function ListPhone({
  titleRef,
  formulas,
  search,
  onSearch,
  onNew,
  empty,
}: {
  readonly titleRef: (node: HTMLElement | null) => void
  readonly formulas: readonly ListedFormula[]
  readonly search: string
  readonly onSearch: (search: string) => void
  readonly onNew: () => void
  /** what stands in the place of a list with nothing in it, or on its way */
  readonly empty: ReactNode
}) {
  return (
    <LibraryScreen
      title={m.list_title()}
      titleRef={titleRef}
      actions={
        <Button aria-label={m.list_new()} onClick={onNew} size="icon">
          <PlusIcon />
        </Button>
      }
    >
      <div {...stylex.props(styles.page)}>
        <LibrarySearch value={search} onSearch={onSearch} />
        {formulas.length === 0 ? (
          empty
        ) : (
          <ul data-testid="formula-list" {...stylex.props(styles.card)}>
            {formulas.map((formula) => (
              <li
                key={formula.id}
                data-testid="formula-row"
                data-status={formula.status}
                {...stylex.props(stylex.defaultMarker())}
              >
                <PageLink
                  page="assessment-formula/editor"
                  params={{ functionId: formula.id }}
                  className={stylex.props(styles.line).className}
                >
                  <span {...stylex.props(styles.words)}>
                    <span {...stylex.props(styles.head)}>
                      <span {...stylex.props(styles.name)}>{formula.name}</span>
                      <StandingTag formula={formula} />
                    </span>
                    <span {...stylex.props(styles.about)}>
                      {formula.description ?? m.editor_descriptionNone()}
                    </span>
                  </span>
                  <ChevronRightIcon size={16} aria-hidden {...stylex.props(styles.onward)} />
                </PageLink>
              </li>
            ))}
          </ul>
        )}
      </div>
    </LibraryScreen>
  )
}
