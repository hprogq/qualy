import { FolioFoot, FootSpace } from '@qualy/ui/folio'
import { Pager } from '@qualy/ui/pager'
import * as m from '#messages'

export interface PageOfTable {
  readonly items: readonly unknown[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
}

interface PagesProps {
  readonly of: PageOfTable
  readonly busy: boolean
  readonly onPage: (page: number) => void
}

/** the pages of a list by number, where it has more than one */
export const ListPages = ({ of: { page, pageSize, total }, busy, onPage }: PagesProps) =>
  total > pageSize ? (
    <Pager
      testId="formula-pager"
      label={m.pagination_label()}
      page={page}
      pageSize={pageSize}
      total={total}
      disabled={busy}
      onPage={onPage}
    />
  ) : null

/** under a table: which of its lines these are, and the way to the others */
export function TableFoot({ of, busy, onPage }: PagesProps) {
  const before = (of.page - 1) * of.pageSize
  return (
    <FolioFoot label={m.pagination_label()}>
      <FootSpace>
        {m.list_shown({ from: before + 1, to: before + of.items.length, total: of.total })}
      </FootSpace>
      <ListPages of={of} busy={busy} onPage={onPage} />
    </FolioFoot>
  )
}
