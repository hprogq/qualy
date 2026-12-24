import * as stylex from '@stylexjs/stylex'
import { PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import { useState } from 'react'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { Unfold } from '@qualy/ui/reveal'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import * as commonMessages from '@qualy/web-i18n/messages'
import { usePageTitle } from '@qualy/web-runtime'
import * as m from '#messages'
import { SearchBox } from './SearchBox.tsx'

const styles = stylex.create({
  // positioned: a closing search folds on top of the row, placed against it
  masthead: {
    position: 'relative',
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  // the size every other page's name is set at: this one was a size larger
  // on a phone, which made the list's own name the loudest thing on a screen
  // whose subject is the rounds under it
  title: {
    margin: 0,
    fontSize: 20,
    fontWeight: 600,
    letterSpacing: '-0.025em',
    lineHeight: 1.3,
  },
  // On a phone the search is a place to go rather than a field standing
  // open: the row already has the page's name in it, and a box wide enough
  // to type a batch name into would leave nowhere to put that name. It
  // opens in the row it sits in, and closes back to its glyph.
  iconButton: {
    display: 'inline-flex',
    width: 36,
    height: 36,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 0,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    color: tokens.surfaceMutedForeground,
    cursor: 'pointer',
  },
  /** the one that starts something is the one that is filled in */
  iconButtonInk: {
    backgroundColor: { default: tokens.primary, ':hover': tokens.primary },
    color: tokens.primaryForeground,
  },
  searchUnfold: { display: 'flex', minWidth: 0, flexGrow: 1, alignItems: 'center', gap: 4 },
  mastheadTools: {
    display: 'flex',
    // it grows only so the search box can have the rest of the row when it
    // opens; with the box shut the glyphs still belong at the far edge,
    // not floated against the page's name
    flexGrow: {
      default: 0,
      [breakpoints.phone]: 1,
    },
    alignItems: 'center',
    justifyContent: 'flex-end',
    // two round glyphs side by side, apart enough that a thumb meant for
    // one does not land on the other
    gap: { default: 10, [breakpoints.phone]: 12 },
  },
  createButton: {
    flexShrink: 0,
  },
})

/**
 * The page's own row: its name and the one thing the page offers as a whole.
 *
 * The search belongs to the list and stands in the list's own row, so a
 * reader who may not create a batch does not get a box stranded in the
 * corner where the button would be. A phone has no room for a box beside the
 * list's pills, so there the search is a glyph in this row that opens into
 * the row.
 */
export function Masthead({
  search,
  onSearch,
  onCreate,
}: {
  search: string
  onSearch: (value: string) => void
  /** undefined for a reader who may not create one */
  onCreate: (() => void) | undefined
}) {
  // The page changes shape on a phone, not just its measurements: both
  // shapes are in the html and the stylesheet shows the one the window has
  // room for (AtWidth). Whether the search has opened into the title's row
  // is the one thing only a running page decides.
  const narrow = useIsMobile()
  const [searchOpen, setSearchOpen] = useState(false)
  const searchInRow = narrow && searchOpen
  // the shell repeats this once the heading itself has scrolled away
  const titleRef = usePageTitle(m.batch_title())
  return (
    <div {...stylex.props(styles.masthead)}>
      {!searchInRow && (
        <h1 ref={titleRef} {...stylex.props(styles.title)}>
          {m.batch_title()}
        </h1>
      )}
      <div {...stylex.props(styles.mastheadTools)}>
        {!searchInRow && (
          <AtWidth below={768}>
            <button
              type="button"
              aria-label={m.batch_search()}
              onClick={() => setSearchOpen(true)}
              {...stylex.props(styles.iconButton)}
            >
              <SearchIcon size={20} aria-hidden />
            </button>
          </AtWidth>
        )}
        <AtWidth below={768}>
          <Unfold
            show={searchOpen}
            onClosed={() => onSearch('')}
            className={stylex.props(styles.searchUnfold).className}
          >
            <SearchBox value={search} onChange={onSearch} inRow />
            <button
              type="button"
              aria-label={commonMessages.action_close()}
              onClick={() => setSearchOpen(false)}
              {...stylex.props(styles.iconButton)}
            >
              <XIcon size={20} aria-hidden />
            </button>
          </Unfold>
        </AtWidth>
        {onCreate !== undefined && !searchInRow && (
          <>
            <AtWidth below={768}>
              <button
                type="button"
                aria-label={m.batch_new()}
                onClick={onCreate}
                {...stylex.props(styles.iconButton, styles.iconButtonInk)}
              >
                <PlusIcon size={20} aria-hidden />
              </button>
            </AtWidth>
            <AtWidth from={768}>
              <Button className={stylex.props(styles.createButton).className} onClick={onCreate}>
                <PlusIcon />
                {m.batch_new()}
              </Button>
            </AtWidth>
          </>
        )}
      </div>
    </div>
  )
}
