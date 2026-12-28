import * as stylex from '@stylexjs/stylex'
import {
  ContentsGap,
  ContentsHead,
  ContentsHeading,
  ContentsLine,
  ContentsList,
  ContentsWaits,
} from '@qualy/ui/folio'
import { marks } from '@qualy/ui/theme/marks.stylex'
import type { Overview } from '../api.ts'
import { IMPORTS, OFFERED } from './reads.ts'
import * as m from '#messages'

const styles = stylex.create({
  dot: {
    display: 'inline-block',
    width: 7,
    height: 7,
    flexShrink: 0,
    borderRadius: 4,
    backgroundColor: marks.due,
  },
})

/** a dot beside something somebody has to do something about */
const Due = () => (
  <span
    role="img"
    aria-label={m.imports_due()}
    title={m.imports_due()}
    {...stylex.props(styles.dot)}
  />
)

/** the library by unit, and the files that are not in it yet */
export function LibraryContents({
  overview,
  chosen,
  onPick,
}: {
  /** missing for as long as it is on its way */
  readonly overview: Overview | undefined
  readonly chosen: string
  readonly onPick: (at: string) => void
}) {
  const line = (id: string, name: string, figure: number, tall = false) => (
    <ContentsLine
      key={id}
      id={id === '' ? 'all' : id}
      name={name}
      {...(figure > 0 ? { figure } : {})}
      chosen={chosen === id}
      tall={tall}
      {...(id === IMPORTS && overview!.inHand.attention > 0 ? { mark: <Due /> } : {})}
      onPick={() => onPick(id)}
    />
  )
  return (
    <>
      <ContentsHead title={m.library_title()} />
      <ContentsList label={m.library_title()}>
        {overview === undefined ? (
          <ContentsWaits />
        ) : (
          <>
            {line('', m.library_all(), overview.all, true)}
            {line(IMPORTS, m.imports_title(), overview.inHand.all, true)}
            {overview.units.length + overview.offered > 0 && (
              <>
                <ContentsGap />
                <ContentsHeading>{m.library_units()}</ContentsHeading>
                {overview.units.map(({ id, name, many }) => line(id, name, many))}
                {overview.offered > 0 && line(OFFERED, m.library_offered(), overview.offered)}
              </>
            )}
          </>
        )}
      </ContentsList>
    </>
  )
}
