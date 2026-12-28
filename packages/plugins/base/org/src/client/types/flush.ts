import * as stylex from '@stylexjs/stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'

const styles = stylex.create({ flush: { marginInline: `calc(${layout.pageGutter} * -1)` } })

/** lines of the hand bring the page's margins themselves */
export const flush = styles.flush
