import * as stylex from '@stylexjs/stylex'
import { Skeleton } from '@qualy/ui/skeleton'

const styles = stylex.create({
  waiting: { display: 'flex', flexDirection: 'column', gap: 26, padding: '22px 28px' },
  row: { display: 'flex', alignItems: 'center', gap: 24 },
  spring: { flexGrow: 1 },
})

/** the rows of a list that is on its way */
export const ListWaiting = () => (
  <div role="status" {...stylex.props(styles.waiting)}>
    {['34%', '46%', '28%', '40%', '36%', '44%'].map((width, index) => (
      <span key={index} {...stylex.props(styles.row)}>
        <Skeleton height={12} width={width} radius={4} />
        <span {...stylex.props(styles.spring)} />
        <Skeleton height={12} width={92} radius={4} />
      </span>
    ))}
  </div>
)
