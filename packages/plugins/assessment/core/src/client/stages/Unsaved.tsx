import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Stages } from './use-stages.ts'
import { unsavedSaid } from './words.ts'
import * as m from '#messages'

const styles = stylex.create({
  root: { display: 'flex', width: '100%', minWidth: 0, alignItems: 'center', gap: 10 },
  // in the hand the words are read whole, over keys as wide as the page
  stacked: { flexDirection: 'column', alignItems: 'stretch', gap: 8, paddingBlock: 4 },
  said: { display: 'block', minWidth: 0, flexGrow: 1 },
  line: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  wrap: { whiteSpace: 'normal' },
  many: { fontWeight: 600, marginInlineEnd: 10 },
  which: { color: tokens.surfaceMutedForeground },
  live: { display: 'block', fontSize: 13, lineHeight: '19px', color: tokens.warningForeground },
  why: { color: tokens.danger, textWrap: 'var(--q-tidy-wrap)' },
  keys: { display: 'flex', flexShrink: 0, gap: 8 },
  keyWide: { height: 44, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
})

/** everything that is changed and not saved, and the two ways out of it */
export function Unsaved({ work, wide = false }: { work: Stages; wide?: boolean }) {
  const { unsaved, stages, refused, ready, saving, drop, save } = work
  const live = stages.some(({ id, standing }) => standing === 'now' && work.edits.has(id))
  const words = (
    <span role={refused === null ? 'status' : 'alert'} {...stylex.props(styles.said)}>
      <span {...stylex.props(styles.line, wide && styles.wrap)}>
        <span {...stylex.props(styles.many)}>
          {m.settings_unsavedCount({ count: unsaved.length })}
        </span>
        <span {...stylex.props(refused === null ? styles.which : styles.why)}>
          {refused ?? unsavedSaid(unsaved)}
        </span>
      </span>
      {live && refused === null && (
        <span {...stylex.props(styles.live)}>{m.stages_liveAtOnce()}</span>
      )}
    </span>
  )
  const size = wide ? stylex.props(styles.keyWide).className : undefined
  const keys = (
    <span {...stylex.props(styles.keys)}>
      <Button variant="outline" disabled={saving} onClick={drop} className={size}>
        {m.settings_discard()}
      </Button>
      <Button disabled={!ready || saving} onClick={save} className={size}>
        {m.plan_saveShort()}
      </Button>
    </span>
  )
  return (
    <div {...stylex.props(styles.root, wide && styles.stacked)}>
      {words}
      {keys}
    </div>
  )
}
