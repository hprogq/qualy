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
import { OFFERED, PENDING } from '../library/reads.ts'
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

export interface ShelfOverview {
  readonly all: number
  readonly offered: number
  readonly pending: { readonly all: number; readonly due: number }
  readonly units: readonly {
    readonly id: string
    readonly name: string
    readonly depth: number
    readonly many: number
  }[]
}

/** what the library keeps of one kind: all of it, what waits, what others offer, and each unit's */
export function ShelfContents({
  title,
  all,
  due,
  overview,
  chosen,
  onPick,
}: {
  readonly title: string
  /** what all of it is called */
  readonly all: string
  /** what the dot beside what waits says */
  readonly due: string
  /** missing for as long as it is on its way */
  readonly overview: ShelfOverview | undefined
  readonly chosen: string
  readonly onPick: (at: string) => void
}) {
  const line = (
    id: string,
    name: string,
    figure: number,
    more: { tall?: true; depth?: number },
  ) => (
    <ContentsLine
      key={id}
      id={id === '' ? 'all' : id}
      name={name}
      figure={figure}
      chosen={chosen === id}
      {...more}
      {...(id === PENDING && overview!.pending.due > 0
        ? {
            mark: <span role="img" aria-label={due} title={due} {...stylex.props(styles.dot)} />,
          }
        : {})}
      onPick={() => onPick(id)}
    />
  )
  return (
    <>
      <ContentsHead title={title} />
      <ContentsList label={title}>
        {overview === undefined ? (
          <ContentsWaits />
        ) : (
          <>
            {line('', all, overview.all, { tall: true })}
            {line(PENDING, m.pending_title(), overview.pending.all, { tall: true })}
            {line(OFFERED, m.library_offered(), overview.offered, { tall: true })}
            {overview.units.length > 0 && (
              <>
                <ContentsGap />
                <ContentsHeading>{m.library_units()}</ContentsHeading>
                {overview.units.map(({ id, name, many, depth }) => line(id, name, many, { depth }))}
              </>
            )}
          </>
        )}
      </ContentsList>
    </>
  )
}
