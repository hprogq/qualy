import * as stylex from '@stylexjs/stylex'
import { SparkleIcon } from 'lucide-react'
import { generated } from '../lib/generated.ts'

const styles = stylex.create({
  glyph: { flexShrink: 0 },
  sized: (size: number) => ({ width: size, height: size }),
})

/** the mark of what a model does or wrote; the words beside it say which, or else `label` does */
export function AiMark({ size = 15, label }: { readonly size?: number; readonly label?: string }) {
  return (
    <SparkleIcon
      {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
      {...stylex.props(generated.mark, styles.glyph, styles.sized(size))}
    />
  )
}
