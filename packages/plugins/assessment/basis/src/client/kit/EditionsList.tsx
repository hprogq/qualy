import * as stylex from '@stylexjs/stylex'
import { ContentsLine, ContentsList } from '@qualy/ui/folio'
import { bench } from '@qualy/ui/theme/bench.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Bar } from '../charter/Bar.tsx'
import { editionName, type Listed } from './edition-name.ts'
import { useEditionWords } from './use-edition-words.ts'
import * as m from '#messages'

// The editions of something of the library, the newest first, beside what is
// otherwise in the one that is open.

const styles = stylex.create({
  side: {
    position: 'relative',
    zIndex: 2,
    display: 'flex',
    boxSizing: 'border-box',
    width: 292,
    flexShrink: 0,
    flexDirection: 'column',
    backgroundColor: tokens.surfaceInset,
    '::after': {
      content: '""',
      position: 'absolute',
      zIndex: -1,
      insetBlock: 0,
      insetInlineEnd: 0,
      width: 1,
      backgroundColor: bench.edge,
    },
  },
  force: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 7,
    marginInlineStart: 'auto',
    paddingInlineStart: 10,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
  },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: marks.settled },
})

/** the one that is in force, among the others */
export const InForce = () => (
  <span {...stylex.props(styles.force)}>
    <span aria-hidden {...stylex.props(styles.dot)} />
    {m.charter_current()}
  </span>
)

export function EditionsList({
  editions,
  current,
  open,
  onPick,
}: {
  readonly editions: readonly Listed[]
  /** the one in force; none where it went out of use */
  readonly current: string | null
  readonly open: string | undefined
  readonly onPick: (id: string) => void
}) {
  const under = useEditionWords()
  return (
    <section aria-label={m.view_versions()} {...stylex.props(styles.side)}>
      <Bar work={false} title={m.view_versions()} />
      <ContentsList label={m.view_versions()}>
        {editions.map((edition) => (
          <ContentsLine
            key={edition.id}
            id={edition.id}
            name={editionName(edition)}
            under={under(edition)}
            {...(edition.id === current ? { mark: <InForce /> } : {})}
            chosen={edition.id === open}
            onPick={() => onPick(edition.id)}
          />
        ))}
      </ContentsList>
    </section>
  )
}
