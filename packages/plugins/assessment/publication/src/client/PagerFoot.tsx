import { CardFoot } from '@qualy/ui/screen'
import { Pager } from '@qualy/ui/pager'
import * as m from '#messages'

/** the foot of a list walked by page number: how many there are, and the pages */
export function PagerFoot({
  page,
  busy,
  onPage,
  summary,
}: {
  page: { readonly page: number; readonly pageSize: number; readonly total: number }
  busy: boolean
  onPage: (page: number) => void
  summary: string
}) {
  return (
    <CardFoot separated={false} compact={page.total <= page.pageSize}>
      <Pager
        testId="publication-pager"
        label={m.pages_label()}
        page={page.page}
        pageSize={page.pageSize}
        total={page.total}
        disabled={busy}
        compactBelow={480}
        summary={summary}
        onPage={onPage}
      />
    </CardFoot>
  )
}
