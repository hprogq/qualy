import * as stylex from '@stylexjs/stylex'
import { PageLink } from '@qualy/web-runtime'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { useColumnWords } from '@qualy/web-table/use-column-words'
import type { ReviewDesk } from './use-desk.ts'
import * as m from '#messages'

const styles = stylex.create({
  key: {
    height: { default: null, [breakpoints.phone]: 44 },
    paddingInline: { default: null, [breakpoints.phone]: layout.pageGutter },
    textDecorationLine: 'none',
  },
  many: { opacity: 0.68, fontVariantNumeric: 'tabular-nums' },
})

/**
 * Begins with the first of the claims that are listed, and goes through them
 * all in the order they stand in. While another choice of them is still being
 * read there is no first one to begin with.
 */
export function BeginKey({ work, run }: { work: ReviewDesk; run: string }) {
  const words = useColumnWords()
  const { data, isPlaceholderData } = work.queue
  if (work.place.view !== 'waiting' || data?.firstId == null) return null
  const says = (
    <>
      {m.queue_begin()}
      <span {...stylex.props(styles.many)}>{words.count(data.total)}</span>
    </>
  )
  return isPlaceholderData ? (
    <Button disabled data-testid="begin-run" className={stylex.props(styles.key).className}>
      {says}
    </Button>
  ) : (
    <Button asChild className={stylex.props(styles.key).className}>
      <PageLink
        page="assessment/review-instance"
        params={{ batchId: work.batch.id, instanceId: data.firstId }}
        search={run === '' ? {} : { run }}
        data-testid="begin-run"
      >
        {says}
      </PageLink>
    </Button>
  )
}
