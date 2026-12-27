import * as stylex from '@stylexjs/stylex'
import { useWhen } from '@qualy/web-runtime/when'

// A moment in a cell: the day and the minute, and where there is no room for
// both the day alone, rather than a minute cut in the middle.

const styles = stylex.create({
  moment: {
    display: 'flex',
    flexWrap: 'wrap',
    height: 22,
    overflow: 'hidden',
    columnGap: 6,
    lineHeight: '22px',
  },
})

export function Moment({ at }: { at: string }) {
  const when = useWhen()
  const instant = Date.parse(at)
  return (
    <span title={when.moment(instant)} {...stylex.props(styles.moment)}>
      <span>{when.day(instant)}</span>
      <span>{when.time(instant)}</span>
    </span>
  )
}
