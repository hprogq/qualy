import { Effect } from 'effect'
import { Headcounts } from '@qualy/auth-contract'
import { Audit } from '@qualy/audit-contract/effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { orgNodeOrder } from '@qualy/org-contract'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { makeWorkbook } from '@qualy/spreadsheet'
import { column, type ExportColumn, filesAtOnce, writeSheet } from '@qualy/spreadsheet/sheets'
import { render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import { StructureExported } from '../actions.ts'
import { actorOf } from './basics.ts'
import type { Forest } from './forest.ts'
import type { NodeView, TypeRow } from './model.ts'
import type * as M from '#messages'

// The structure as a file: a row to each unit the reader may see, in the order
// the tree is read in, with how many people stand there for whoever may know.

const m = messageRefs<typeof M>(import.meta.url)

interface Row {
  readonly node: NodeView
  readonly path: readonly string[]
  readonly own: number
  readonly all: number
}

export const exportStructure = Effect.fn('Org.exportStructure')(function* (
  org: Pick<Forest, 'readForest'> & {
    readonly listTypes: (tenantId: string, as: Principal) => Effect.Effect<readonly TypeRow[], any>
  },
  as: Principal,
  nodeId: string | undefined,
  locale: SupportedLocale,
) {
  const audit = yield* Audit
  const headcounts = yield* Headcounts
  const say = (said: Text) => render(said, { locale })
  const { roots, nodes } = yield* org.readForest(as.tenantId, nodeId, as)
  const types = new Map((yield* org.listTypes(as.tenantId, as)).map((type) => [type.id, type.name]))
  const counts = yield* headcounts.atUnits(as)

  const order = orgNodeOrder(locale)
  const starts = new Set(roots)
  const under = new Map<string, NodeView[]>()
  for (const node of nodes.toSorted(order)) {
    if (node.parentId === null || starts.has(node.id)) continue
    const siblings = under.get(node.parentId)
    if (siblings === undefined) under.set(node.parentId, [node])
    else siblings.push(node)
  }
  const rows: Row[] = []
  const walk = (node: NodeView, above: readonly string[]): number => {
    const own = counts?.get(node.id) ?? 0
    const at = rows.push({ node, path: [...above, node.name], own, all: own }) - 1
    let all = own
    for (const child of under.get(node.id) ?? []) all += walk(child, [...above, node.name])
    rows[at] = { ...rows[at]!, all }
    return all
  }
  for (const root of nodes.filter((node) => starts.has(node.id)).toSorted(order)) walk(root, [])

  const columns: readonly ExportColumn<Row>[] = [
    column(say(text(m.export_unit)), 'text', 26, ({ node }) => node.name),
    column(say(text(m.export_type)), 'text', 12, ({ node }) => types.get(node.orgTypeId) ?? null),
    column(say(text(m.export_parent)), 'text', 22, ({ path }) => path.at(-2) ?? null),
    column(say(text(m.export_path)), 'text', 44, ({ path }) => path.join(' / ')),
    ...(counts === null
      ? []
      : [
          column<Row>(say(text(m.export_own)), 'number', 12, ({ own }) => own),
          column<Row>(say(text(m.export_all)), 'number', 12, ({ all }) => all),
        ]),
  ]
  return yield* filesAtOnce.withPermit(
    Effect.gen(function* () {
      const book = makeWorkbook()
      yield* writeSheet(book, say(text(m.export_sheet)), columns, rows, (some) =>
        Effect.succeed(some),
      )
      const bytes = yield* Effect.promise(() => book.finish())
      yield* transaction(
        audit.record(StructureExported, {
          tenantId: as.tenantId,
          actor: actorOf(as),
          details: { units: rows.length },
        }),
      )
      return bytes
    }),
  )
})
