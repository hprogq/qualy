/**
 * What one reader is offered of what others published.
 *
 * One predicate, and the same one behind every way of reaching a template -
 * listing them, opening one, copying one. Discovery and copying must never
 * drift into two rules: a version excluded from a reader's list but copyable
 * by version id would be a hole shaped exactly like the product decision it
 * contradicts.
 */

import { Effect } from 'effect'
import { sql } from 'kysely'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { likeContains, pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import type { FormulaContent } from '../../content.ts'
import { query, type Scoped } from '../db.ts'
import { FormulaTemplateNotFound } from '../errors.ts'
import { namesParameter } from '../library/search.ts'

/** who asks, and where they stand; standing nowhere reaches nothing rather than everything */
export interface TemplateReader {
  readonly userId: string
  readonly nodeId: string | null
}

export interface TemplateSummary {
  readonly versionId: string
  readonly functionId: string
  readonly functionName: string
  readonly description: string | null
  readonly versionNo: number
  readonly releaseName: string
  readonly publishedAt: Date
  readonly authorUserId: string
  /** null when the author's row is gone; a template does not depend on it */
  readonly authorName: string | null
  /** what it has to be told: the first thing that says whether it fits */
  readonly parameters: NormalizedInputSchema
  readonly sourceStatus: 'active' | 'archived'
}

export interface TemplateDetail extends TemplateSummary, FormulaContent {
  readonly releaseNotes: string | null
  /** the newest version of it this reader is offered, which may be another */
  readonly newestVersionNo: number
  /** how many of its versions they are offered */
  readonly versionCount: number
  /** how many formulas of theirs were started from it, whichever version */
  readonly copyCount: number
}

export interface TemplateVersion {
  readonly versionId: string
  readonly versionNo: number
  readonly releaseName: string
  readonly releaseNotes: string | null
  readonly publishedAt: Date
}

export interface TemplateCopy {
  readonly functionId: string
  readonly name: string
  readonly status: 'active' | 'archived'
  /** the version it was started from, whether or not it is still offered */
  readonly versionNo: number
  readonly releaseName: string
}

export interface NumberedPage<Item> {
  readonly items: readonly Item[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
}

export interface PageAsked {
  readonly limit?: number
  readonly page?: number
}

/** every published version as a template read projects it, summary and detail alike */
const TEMPLATE_COLUMNS = [
  'v.id as versionId',
  'v.functionId as functionId',
  'f.name as functionName',
  'f.description as description',
  'v.versionNo as versionNo',
  'v.releaseName as releaseName',
  'v.publishedAt as publishedAt',
  'v.parameters as parameters',
  'f.createdBy as authorUserId',
  'f.archivedAt as archivedAt',
] as const

const statusOf = (archivedAt: Date | null) => (archivedAt === null ? 'active' : 'archived')

const summaryOf = <Row extends { readonly archivedAt: Date | null }>({
  archivedAt,
  ...row
}: Row) => ({ ...row, sourceStatus: statusOf(archivedAt) as 'active' | 'archived' })

/** the published versions of a tenant, each with the function it is one of */
const withFormula = (k: Scoped, tenantId: string) =>
  k
    .selectFrom('FormulaVersion as v')
    .innerJoin('FormulaFunction as f', (join) =>
      join.onRef('f.tenantId', '=', 'v.tenantId').onRef('f.id', '=', 'v.functionId'),
    )
    .where('v.tenantId', '=', tenantId)

/**
 * The published versions that are templates for this reader, each with the
 * function it is one of.
 *
 * Their own work is not a template to them; it is already in their library.
 */
export const offeredTo = (
  k: Scoped,
  tenantId: string,
  { userId, nodeId }: { readonly userId: string; readonly nodeId: string },
) =>
  withFormula(k, tenantId)
    .where('f.createdBy', '<>', userId)
    .where((eb) =>
      eb.exists(
        eb
          .selectFrom('FormulaShareScope as s')
          .innerJoin('OrgNode as scope', (join) =>
            join.onRef('scope.tenantId', '=', 's.tenantId').onRef('scope.id', '=', 's.orgNodeId'),
          )
          .innerJoin('OrgNode as viewer', (join) =>
            join.onRef('viewer.tenantId', '=', 's.tenantId').on('viewer.id', '=', nodeId),
          )
          .select('s.versionId')
          .whereRef('s.tenantId', '=', 'v.tenantId')
          .whereRef('s.versionId', '=', 'v.id')
          // ltree containment, PostgreSQL's own operator
          .where((q) => sql<boolean>`${q.ref('viewer.path')} <@ ${q.ref('scope.path')}`),
      ),
    )

const windowOf = (asked: PageAsked | undefined, total: number) => {
  const size = sizeOf(asked)
  const { page, offset } = pageWindow(
    pageNumber(asked?.page === undefined ? undefined : String(asked.page)),
    size,
    total,
  )
  return { page, offset, size }
}

const sizeOf = (asked: PageAsked | undefined) =>
  pageSize(asked?.limit === undefined ? undefined : String(asked.limit), DEFAULT_PAGE_SIZE)

const READING = { isolation: 'repeatable read', readOnly: true } as const

/**
 * The formulas this reader is offered, one line to each: a formula whose
 * author published again and offered that too is still one formula, and what
 * is said of it is its newest version.
 */
export const listTemplates = (
  tenantId: string,
  { userId, nodeId }: TemplateReader,
  asked?: PageAsked & { readonly search?: string | undefined },
) =>
  transaction(
    Effect.gen(function* () {
      if (nodeId === null) return { items: [], total: 0, page: 1, pageSize: sizeOf(asked) }
      const search = asked?.search?.trim() ?? ''
      const newest = (k: Scoped) => {
        const all = withFormula(k, tenantId).where(
          'v.id',
          'in',
          offeredTo(k, tenantId, { userId, nodeId })
            .distinctOn('v.functionId')
            .select('v.id')
            .orderBy('v.functionId')
            .orderBy('v.versionNo', 'desc'),
        )
        if (search === '') return all
        const like = likeContains(search)
        return all.where((eb) =>
          eb.or([
            eb('f.name', 'ilike', like),
            eb('f.description', 'ilike', like),
            namesParameter(sql.ref('v.parameters'), like),
          ]),
        )
      }
      const { count } = yield* query((k) =>
        newest(k)
          .select((eb) => eb.fn.countAll<string>().as('count'))
          .executeTakeFirstOrThrow(),
      )
      const total = Number(count)
      const { page, offset, size } = windowOf(asked, total)
      const rows = yield* query((k) =>
        newest(k)
          .leftJoin('User as u', (join) =>
            join.onRef('u.tenantId', '=', 'f.tenantId').onRef('u.id', '=', 'f.createdBy'),
          )
          .select([...TEMPLATE_COLUMNS, 'u.displayName as authorName'])
          .orderBy('v.publishedAt', 'desc')
          .orderBy('v.id', 'desc')
          .limit(size)
          .offset(offset)
          .execute(),
      )
      return { items: rows.map(summaryOf), total, page, pageSize: size }
    }),
    READING,
  )

/**
 * The formula a version is one of, for a reader who is offered it. A version
 * somebody can name but not discover is not a template to them, and saying so
 * any other way would tell them it exists.
 */
const formulaOffered = Effect.fnUntraced(function* (
  tenantId: string,
  versionId: string,
  { userId, nodeId }: TemplateReader,
) {
  if (nodeId === null) return yield* new FormulaTemplateNotFound()
  const reader = { userId, nodeId }
  const found = yield* query((k) =>
    offeredTo(k, tenantId, reader)
      .select('v.functionId as functionId')
      .where('v.id', '=', versionId)
      .executeTakeFirst(),
  )
  if (found === undefined) return yield* new FormulaTemplateNotFound()
  return { functionId: found.functionId, reader }
})

/** what a reader started from any version of a formula, the newest first */
const copiesOf = (k: Scoped, tenantId: string, functionId: string, userId: string) =>
  k
    .selectFrom('FormulaFunction as c')
    .innerJoin('FormulaVersion as from', (join) =>
      join.onRef('from.tenantId', '=', 'c.tenantId').onRef('from.id', '=', 'c.copiedFromVersionId'),
    )
    .where('c.tenantId', '=', tenantId)
    .where('c.createdBy', '=', userId)
    .where('from.functionId', '=', functionId)

export const getTemplate = (tenantId: string, versionId: string, asked: TemplateReader) =>
  transaction(
    Effect.gen(function* () {
      const { functionId, reader } = yield* formulaOffered(tenantId, versionId, asked)
      const { archivedAt, ...row } = yield* query((k) =>
        offeredTo(k, tenantId, reader)
          .leftJoin('User as u', (join) =>
            join.onRef('u.tenantId', '=', 'f.tenantId').onRef('u.id', '=', 'f.createdBy'),
          )
          .select([
            ...TEMPLATE_COLUMNS,
            'u.displayName as authorName',
            'v.releaseNotes as releaseNotes',
            'v.language as language',
            'v.source as source',
            'v.examples as examples',
          ])
          .where('v.id', '=', versionId)
          .executeTakeFirstOrThrow(),
      )
      const { versionCount, newestVersionNo } = yield* query((k) =>
        offeredTo(k, tenantId, reader)
          .where('v.functionId', '=', functionId)
          .select((eb) => [
            eb.fn.countAll<string>().as('versionCount'),
            eb.fn.max('v.versionNo').as('newestVersionNo'),
          ])
          .executeTakeFirstOrThrow(),
      )
      const { copyCount } = yield* query((k) =>
        copiesOf(k, tenantId, functionId, reader.userId)
          .select((eb) => eb.fn.countAll<string>().as('copyCount'))
          .executeTakeFirstOrThrow(),
      )
      return {
        ...summaryOf({ archivedAt, ...row }),
        newestVersionNo,
        versionCount: Number(versionCount),
        copyCount: Number(copyCount),
      }
    }),
    READING,
  )

/** the versions of a formula this reader is offered, the newest first */
export const listTemplateVersions = (
  tenantId: string,
  versionId: string,
  asked: TemplateReader,
  page?: PageAsked,
) =>
  transaction(
    Effect.gen(function* () {
      const { functionId, reader } = yield* formulaOffered(tenantId, versionId, asked)
      const offered = (k: Scoped) =>
        offeredTo(k, tenantId, reader).where('v.functionId', '=', functionId)
      const { count } = yield* query((k) =>
        offered(k)
          .select((eb) => eb.fn.countAll<string>().as('count'))
          .executeTakeFirstOrThrow(),
      )
      const window = windowOf(page, Number(count))
      const items = yield* query((k) =>
        offered(k)
          .select([
            'v.id as versionId',
            'v.versionNo as versionNo',
            'v.releaseName as releaseName',
            'v.releaseNotes as releaseNotes',
            'v.publishedAt as publishedAt',
          ])
          .orderBy('v.versionNo', 'desc')
          .limit(window.size)
          .offset(window.offset)
          .execute(),
      )
      return { items, total: Number(count), page: window.page, pageSize: window.size }
    }),
    READING,
  )

/** what this reader started from it, from whichever version, the newest first */
export const listTemplateCopies = (
  tenantId: string,
  versionId: string,
  asked: TemplateReader,
  page?: PageAsked,
) =>
  transaction(
    Effect.gen(function* () {
      const { functionId, reader } = yield* formulaOffered(tenantId, versionId, asked)
      const copies = (k: Scoped) => copiesOf(k, tenantId, functionId, reader.userId)
      const { count } = yield* query((k) =>
        copies(k)
          .select((eb) => eb.fn.countAll<string>().as('count'))
          .executeTakeFirstOrThrow(),
      )
      const window = windowOf(page, Number(count))
      const rows = yield* query((k) =>
        copies(k)
          .select([
            'c.id as functionId',
            'c.name as name',
            'c.archivedAt as archivedAt',
            'from.versionNo as versionNo',
            'from.releaseName as releaseName',
          ])
          .orderBy('c.createdAt', 'desc')
          .orderBy('c.id', 'desc')
          .limit(window.size)
          .offset(window.offset)
          .execute(),
      )
      return {
        items: rows.map(({ archivedAt, ...row }): TemplateCopy => ({
          ...row,
          status: statusOf(archivedAt),
        })),
        total: Number(count),
        page: window.page,
        pageSize: window.size,
      }
    }),
    READING,
  )
