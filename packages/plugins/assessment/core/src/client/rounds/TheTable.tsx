import { type ComponentProps, Suspense, useState } from 'react'
import { type TableOfRounds, theTable } from './the-table.ts'

/** the table, given with the page or fetched for it (the-table.ts) */
export function TheTable({
  given,
  ...props
}: ComponentProps<TableOfRounds> & { given: TableOfRounds | undefined }) {
  // one and the same for as long as it stands there
  const [Table] = useState(() => given ?? theTable())
  return (
    <Suspense>
      <Table {...props} />
    </Suspense>
  )
}
