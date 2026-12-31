import * as stylex from '@stylexjs/stylex'
import { KIND_ICON } from '@qualy/ui/kind-icon'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { FieldType } from './editor/draft/shape.ts'
import { TYPE_LABEL } from './editor/words.ts'

const styles = stylex.create({
  sign: { display: 'inline-flex', flexShrink: 0, color: tokens.mutedForeground },
  glyph: { width: 15, height: 15 },
})

/** what kind of value is asked for, by its sign: wherever a field, a determination or a parameter is told */
export function KindSign({ type }: { type: FieldType }) {
  const Glyph = KIND_ICON[type]
  const name = TYPE_LABEL[type]()
  return (
    <span role="img" aria-label={name} title={name} {...stylex.props(styles.sign)}>
      <Glyph aria-hidden {...stylex.props(styles.glyph)} />
    </span>
  )
}
