import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { setupPage } from '../shape.stylex.ts'
import type { VersionRecord } from './use-versions.ts'
import * as m from '#messages'

// What whoever saved a version chose for the claims there were, in the words
// it was chosen in.

const styles = stylex.create({
  done: {
    marginBlockStart: 22,
    paddingBlockStart: 18,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: { default: '24px', [breakpoints.phone]: '26px' },
  },
  title: {
    margin: 0,
    marginBlockEnd: 8,
    fontSize: 'inherit',
    lineHeight: 'inherit',
    fontWeight: 600,
  },
  rows: { margin: 0 },
  row: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 360px) minmax(0, 1fr)',
      [setupPage.single]: 'minmax(0, 1fr)',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 24,
    paddingBlockEnd: { default: 12, ':last-child': 0 },
  },
  what: { color: tokens.mutedForeground },
  says: { margin: 0 },
  nothing: { margin: 0, color: tokens.mutedForeground },
})

type Handled = NonNullable<VersionRecord['handled']>
type Told = readonly (readonly [string, string])[]

const returnedWords = ({ within }: NonNullable<Handled['form']>): string =>
  within === null
    ? m.versions_returned()
    : within.kind === 'days'
      ? m.versions_returnedWithin({ count: within.days })
      : m.versions_returnedUntilEnd()

type Handling = NonNullable<Handled['form']>['inReview']

/** which claims, with how many they were where that was noted; none were nothing to choose about */
const about = (
  { claims }: Pick<Handling, 'claims'>,
  counted: (inputs: { count: number }) => string,
  uncounted: () => string,
): string | null =>
  claims === 0 ? null : claims === null ? uncounted() : counted({ count: claims })

const formWords = (form: NonNullable<Handled['form']>): Told => {
  const [open, passed] = [
    about(form.inReview, m.versions_shortOpen, m.versions_shortOpenAny),
    about(form.approved, m.versions_shortPassed, m.versions_shortPassedAny),
  ]
  return [
    ...(open === null
      ? []
      : [
          [
            open,
            form.inReview.choice === 'return' ? returnedWords(form) : m.versions_keptOpen(),
          ] as const,
        ]),
    ...(passed === null
      ? []
      : [
          [
            passed,
            form.approved.choice === 'return' ? returnedWords(form) : m.versions_keptPassed(),
          ] as const,
        ]),
  ]
}

const reviewWords = ({ claims, choice, landing, moved }: NonNullable<Handled['review']>): Told => {
  const what = about({ claims }, m.versions_open, m.versions_openAny)
  if (what === null) return []
  return [
    [
      what,
      choice === 'keep'
        ? m.versions_openKept()
        : m.versions_openMoved({
            count: moved,
            landing: (landing === 'current-stage' ? m.versions_landHere : m.versions_landStart)(),
          }),
    ],
  ]
}

const scoringWords = ({ claims, changed }: NonNullable<Handled['scoring']>): Told => [
  [
    m.versions_passed({ count: claims }),
    changed === 0 ? m.versions_rescoredSame() : m.versions_rescored({ count: changed }),
  ],
]

export function HandledPart({ handled }: { handled: VersionRecord['handled'] }) {
  const told: Told =
    handled === null
      ? []
      : [
          ...(handled.form === null ? [] : formWords(handled.form)),
          ...(handled.review === null ? [] : reviewWords(handled.review)),
          ...(handled.scoring === null ? [] : scoringWords(handled.scoring)),
        ]
  return (
    <section data-testid="version-handled" data-enters="" {...stylex.props(styles.done)}>
      <h3 {...stylex.props(styles.title)}>{m.versions_done()}</h3>
      {told.length === 0 ? (
        <p {...stylex.props(styles.nothing)}>{m.versions_doneNothing()}</p>
      ) : (
        <dl {...stylex.props(styles.rows)}>
          {told.map(([what, says]) => (
            <div key={what} {...stylex.props(styles.row)}>
              <dt {...stylex.props(styles.what)}>{what}</dt>
              <dd {...stylex.props(styles.says)}>{says}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
