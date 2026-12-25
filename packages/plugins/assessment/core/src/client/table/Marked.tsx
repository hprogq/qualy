import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

const styles = stylex.create({
  hit: {
    borderRadius: 3,
    color: 'inherit',
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 30%, transparent)`,
  },
})

/** a few words with the ones being looked for picked out in them */
export function Marked({ text, sought }: { text: string; sought: string }) {
  const words = sought.trim()
  const at = words === '' ? -1 : text.toLowerCase().indexOf(words.toLowerCase())
  if (at === -1) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <mark {...stylex.props(styles.hit)}>{text.slice(at, at + words.length)}</mark>
      {text.slice(at + words.length)}
    </>
  )
}
