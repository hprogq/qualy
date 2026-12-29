import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ownWords } from '../../charters/tree.ts'
import type { Clause } from '../api.ts'
import { ChangeLine, type How, Now, Was } from '../kit/ChangeLine.tsx'
import { ClauseDiffers } from '../kit/ClauseDiffers.tsx'
import { ClauseText } from '../kit/ClauseText.tsx'
import { clauseName, sectionName } from './clause-names.ts'
import * as m from '#messages'

// One clause of an edition beside the same one in another.

const styles = stylex.create({
  gone: {
    color: tokens.mutedForeground,
    textDecorationLine: 'line-through',
    textDecorationColor: marks.past,
  },
  come: {
    display: 'block',
    marginInline: -4,
    paddingInline: 4,
    borderRadius: 4,
    backgroundColor: `color-mix(in oklab, ${tokens.success} 13%, transparent)`,
  },
  still: { color: tokens.surfaceMutedForeground },
  // where somebody decides about several of them at once, none of them takes all the room
  short: {
    display: '-webkit-box',
    overflow: 'hidden',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 3,
  },
  heading: { fontWeight: 600 },
})

export type Said = Pick<
  Clause,
  'kind' | 'label' | 'path' | 'seat' | 'origin' | 'topic' | 'topicDrafted' | 'body'
>

const nameOf = (was: Said | null, now: Said | null): ReactNode => {
  const [before, after] = [was, now].map((one) => (one === null ? '' : clauseName(one)))
  if (was === null || now === null || before === after) return after || before
  return (
    <>
      <Was>{before}</Was>
      <Now>{after}</Now>
    </>
  )
}

const HOW: Readonly<Record<How, () => string>> = {
  added: m.change_added,
  changed: m.change_changed,
  removed: m.change_removed,
  same: m.change_same,
}

export function ChangeRow({
  was,
  now,
  how,
  weighs = false,
}: {
  /** null for one that is new */
  readonly was: Said | null
  /** null for one that is gone */
  readonly now: Said | null
  readonly how: How
  /** in a window where somebody decides by what became of it: that is said of every one */
  readonly weighs?: boolean
}) {
  const said = (now ?? was)!
  const section = said.kind === 'section'
  const words = (one: Said) => (section ? sectionName(one) : ownWords(one))
  return (
    <ChangeLine
      testId="clause-change"
      how={how}
      name={section ? null : nameOf(was, now)}
      under={
        weighs || how === 'added' || how === 'removed'
          ? HOW[how]()
          : said.topicDrafted && said.topic
      }
      due={weighs && how !== 'same'}
      flush={weighs}
    >
      {how === 'changed' ? (
        <div {...stylex.props(section && styles.heading)}>
          <ClauseDiffers was={words(was!)} now={words(now!)} brief={weighs} />
        </div>
      ) : (
        <div
          {...stylex.props(
            section && styles.heading,
            how === 'removed' && styles.gone,
            how === 'added' && styles.come,
            how === 'same' && weighs && styles.still,
            weighs && styles.short,
          )}
        >
          <ClauseText body={words(said)} />
        </div>
      )}
    </ChangeLine>
  )
}
