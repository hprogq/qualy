import { type ReactNode } from 'react'

import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'
import { tokens } from '../../theme/tokens.stylex.ts'
import { breakpoints } from '../../theme/breakpoints.stylex.ts'
import { PageContainer } from '../page-container.tsx'
import { Settling } from '../reveal.tsx'
import { useBandFoot } from './band-foot.tsx'
import { Tabs, TabsList, TabsTrigger } from '../tabs.tsx'

const styles = stylex.create({
  band: {
    position: 'relative',
    flexShrink: 0,
    overflow: 'hidden',
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
    backgroundColor: tokens.background,
  },
  // Fine diagonal hairlines gathered in the far corner and gone before they
  // reach the words: the same band every other application in the product
  // opens on, so that moving between them does not change the furniture.
  hairlines: {
    position: 'absolute',
    inset: 0,
    pointerEvents: 'none',
    opacity: 0.06,
    color: tokens.foreground,
    backgroundImage: 'repeating-linear-gradient(-45deg, currentColor 0 1px, transparent 1px 24px)',
    maskImage: 'radial-gradient(130% 115% at 100% 0%, black, transparent 62%)',
  },
  bandInset: {
    position: 'relative',
    display: 'flex',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    columnGap: 20,
    rowGap: 12,
    // One row at every width. Wrapping was what made one page's band taller
    // than the next's - and the row of sections hanging under it therefore
    // landed at a different height on each, which reads as the page jumping
    // when you move between them. Narrow, the actions are one press, and one
    // press fits beside the words.
    flexWrap: 'nowrap',
    paddingTop: { default: 22, [breakpoints.tablet]: 22, [breakpoints.desktop]: 22 },
    paddingBottom: 22,
  },
  /** where a row follows it, the words give up some of their own foot */
  bandInsetAbove: { paddingBottom: { default: 22, [breakpoints.phone]: 10 } },
  bandInsetBackAbove: { paddingBottom: { default: 18, [breakpoints.phone]: 10 } },
  // a page reached from a list opens on the way back to it, so the band
  // starts a little higher and ends a little sooner
  bandInsetBack: {
    paddingTop: { default: 14, [breakpoints.tablet]: 14, [breakpoints.desktop]: 14 },
    paddingBottom: 18,
  },
  // What the shell hangs under a band's words: the sections of whatever
  // this page is part of, drawn where the reader's eye already is rather
  // than in a bar above the page's own name.
  //
  // Only a phone's: anything wider has them down the side.
  //
  // Bled back out to the window's edges, because a row that scrolls has to
  // start and end at the screen or the last chip reads as the last section.
  // A ROW OF THE BAND, not a third thing inside the row the words and the
  // actions share: put in there it was a full-width item in a run that does
  // not wrap, and every page's title and actions were crushed to nothing.
  underBand: {
    display: { default: 'none', [breakpoints.phone]: 'flex' },
    minWidth: 0,
    alignItems: 'center',
    // The shorthand first, then the one end that differs. Given only the two
    // long-hand ends, the container's own `paddingBlock` won and the row
    // kept a block of air above it as well as below - two sixteens where the
    // band's own foot had already left one. Both ends are said at every
    // width: the container gives a tablet's top a figure of its own, which a
    // shorthand here does not reach, and the row stood 32 below the words.
    paddingBlock: 0,
    paddingTop: { default: 0, [breakpoints.tablet]: 0, [breakpoints.desktop]: 0 },
    paddingBottom: 12,
  },
  underRow: { display: 'flex', minWidth: 0, width: '100%', alignItems: 'center' },
  // A floor under the words, so every page's band is the same height.
  //
  // One page has a description and the next has none, and the row of
  // sections hanging under the band therefore landed at a different height
  // on each - which made switching between them look like the page jumping.
  // The floor is a title and a line of description; a page with only a title
  // keeps the room rather than closing up.
  words: {
    display: 'flex',
    minWidth: 0,
    minHeight: 54,
    flexDirection: 'column',
    gap: 5,
  },
  /** a page reached from a list opens on the way back, which is its own floor */
  wordsBack: { minHeight: 0, gap: 8 },
  // The row the name is on has a height of its own, so that what rides
  // beside it - a view switch, a chip saying what kind of thing this is -
  // cannot change it. Anything taller than the name was making one page's
  // band taller than the next's, and the sections hanging under the band
  // moved by the difference.
  titleRow: {
    display: 'flex',
    minWidth: 0,
    minHeight: { default: 36, [breakpoints.phone]: 30, [breakpoints.tablet]: 30 },
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  // the name and the state it is in are one line of words
  nameLine: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 14,
  },
  title: {
    margin: 0,
    minWidth: 0,
    fontSize: 20,
    lineHeight: 1.3,
    fontWeight: 600,
    letterSpacing: '-0.025em',
  },
  description: {
    margin: 0,
    maxWidth: '72ch',
    // One line where the band's height is being held to one figure: a page
    // whose sentence is a few words longer than its neighbour's wrapped, and
    // took the row of sections under the band down with it.
    overflow: { default: null, [breakpoints.phone]: 'hidden', [breakpoints.tablet]: 'hidden' },
    textOverflow: {
      default: null,
      [breakpoints.phone]: 'ellipsis',
      [breakpoints.tablet]: 'ellipsis',
    },
    whiteSpace: { default: null, [breakpoints.phone]: 'nowrap', [breakpoints.tablet]: 'nowrap' },
    fontSize: 14,
    lineHeight: 1.6,
    color: tokens.mutedForeground,
    textWrap: 'pretty',
  },
  descriptionBack: { fontSize: 13 },
  actions: {
    display: 'flex',
    maxWidth: '100%',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },

  stack: {
    display: 'flex',
    flexDirection: 'column',
    paddingTop: { default: 18, [breakpoints.tablet]: 18, [breakpoints.desktop]: 18 },
  },
  // the page arrives as one thing, a beat after its heading: the cards of a
  // page are read at a glance, so they do not queue up one behind another
  arrival: { display: 'flex', minWidth: 0, flexDirection: 'column', flexGrow: 1, gap: 14 },
})

export function Screen({
  title,
  titleRef,
  status,
  titleAside,
  description,
  back,
  actions,
  size = 'default',
  children,
}: {
  title: ReactNode
  /**
   * The heading itself, for whoever watches it scroll away.
   *
   * A phone's bar says the page's name once the page's own heading has gone
   * under it, and the only way to know that has happened is to be given the
   * heading.
   */
  titleRef?: (node: HTMLElement | null) => void
  /** the state it is in, in words that stand on the name's own line */
  status?: ReactNode
  /** beside the name: a tag saying what kind of thing it is, a view switch */
  titleAside?: ReactNode
  description?: ReactNode
  /** the way back to the list this page was opened from */
  back?: ReactNode
  /** what this page offers as a whole: a view switch, an import, a create */
  actions?: ReactNode
  size?: 'default' | 'broad' | 'wide' | 'full'
  children: ReactNode
}) {
  const sub = back !== undefined
  const under = useBandFoot()
  return (
    <>
      {/* edge to edge: a band inset inside the page's own width is a card
          pretending to be a header */}
      <div {...stylex.props(styles.band)}>
        <span aria-hidden {...stylex.props(styles.hairlines)} />
        <PageContainer
          size={size}
          xstyle={[
            styles.bandInset,
            sub && styles.bandInsetBack,
            under !== null && (sub ? styles.bandInsetBackAbove : styles.bandInsetAbove),
          ]}
        >
          <div {...stylex.props(styles.words, sub && styles.wordsBack)}>
            {back}
            <div {...stylex.props(styles.titleRow)}>
              <div {...stylex.props(styles.nameLine)}>
                <h1 ref={titleRef} {...stylex.props(styles.title)}>
                  {title}
                </h1>
                {status}
              </div>
              {titleAside}
            </div>
            {description !== undefined && description !== '' && (
              <p {...stylex.props(styles.description, sub && styles.descriptionBack)}>
                {description}
              </p>
            )}
          </div>
          {actions !== undefined && <div {...stylex.props(styles.actions)}>{actions}</div>}
        </PageContainer>
        {under !== null && (
          <PageContainer size={size} xstyle={styles.underBand} data-band-foot="">
            {/* named, so crossing to another page moves this band from where
                it was rather than drawing it where it now is */}
            <Settling name="band-foot" className={stylex.props(styles.underRow).className}>
              {under}
            </Settling>
          </PageContainer>
        )}
      </div>
      <PageContainer size={size} xstyle={styles.stack}>
        <div {...stylex.props(styles.arrival)}>{children}</div>
      </PageContainer>
    </>
  )
}

/**
 * A choice between a few views of the same page.
 *
 * A tablist, not a radio group: each option swaps what the page shows, and
 * that is what a reader's screen reader should hear. The widget's segmented
 * control is the right shape for choosing a VALUE, which is a different
 * question from choosing a VIEW.
 *
 * It wears the segmented look because this is what a filter row asks for -
 * and because these appear in pairs. Two underlined rows side by side read
 * as one tablist with two things selected at once.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  xstyle,
}: {
  value: T
  onChange: (next: T) => void
  options: readonly { value: T; label: ReactNode }[]
  /** spoken name for the group; the options name themselves */
  label: string
  xstyle?: StyleXStyles
}) {
  return (
    <Tabs
      variant="segmented"
      value={value}
      onValueChange={(next) => onChange(next as T)}
      xstyle={xstyle}
    >
      <TabsList aria-label={label}>
        {options.map((option) => (
          <TabsTrigger key={option.value} value={option.value}>
            {option.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
}
