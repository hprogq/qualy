import { Effect } from 'effect'
import { AssessmentScoringUses } from '@qualy/plugin-assessment/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import { RUNTIME_REF_KIND } from '../../scoring/formula-calculator.ts'
import { query } from '../db.ts'
import type { Authority } from './authority.ts'
import type { PageRequest } from './rows.ts'

// What is scored by a formula: the questions that run one of its versions.
// Which those are is the rounds' own to say, and how much of it this person is
// told is theirs as well.

export const makeUses = Effect.fnUntraced(function* ({ authoringRow }: Authority) {
  const uses = yield* AssessmentScoringUses

  /** the questions that run any of these versions, as this person may know of them */
  const usesOf = Effect.fnUntraced(function* (as: Principal, versionIds: readonly string[]) {
    const { named, unnamed } = yield* uses.of(
      as.tenantId,
      { kind: RUNTIME_REF_KIND, ids: versionIds },
      as,
    )
    const byVersion = new Map<string, (typeof named)[number][]>()
    for (const use of named) {
      byVersion.set(use.runtimeId, [...(byVersion.get(use.runtimeId) ?? []), use])
    }
    const elsewhere = (ids: readonly string[]) =>
      ids.reduce((sum, id) => sum + (unnamed.get(id) ?? 0), 0)
    return {
      named,
      elsewhere,
      of: (ids: readonly string[]) => ids.flatMap((id) => byVersion.get(id) ?? []),
      countOf: (ids: readonly string[]) =>
        ids.reduce((sum, id) => sum + (byVersion.get(id)?.length ?? 0), 0) + elsewhere(ids),
    }
  })

  const listUses = Effect.fn('FormulaLibrary.listUses')(function* (
    functionId: string,
    asked: PageRequest & { readonly versionNo?: string | undefined },
    as: Principal,
  ) {
    yield* authoringRow(functionId, as)
    const versions = yield* query((k) => {
      const all = k
        .selectFrom('FormulaVersion')
        .select(['id', 'versionNo', 'releaseName'])
        .where('tenantId', '=', as.tenantId)
        .where('functionId', '=', functionId)
      return (
        asked.versionNo === undefined ? all : all.where('versionNo', '=', Number(asked.versionNo))
      ).execute()
    })
    const byId = new Map(versions.map((version) => [version.id, version]))
    const uses = yield* usesOf(as, [...byId.keys()])
    const size = pageSize(asked.limit, DEFAULT_PAGE_SIZE)
    const window = pageWindow(pageNumber(asked.page), size, uses.named.length)
    return {
      items: uses.named
        .slice(window.offset, window.offset + size)
        .map(({ runtimeId, batch, item }) => {
          const { versionNo, releaseName } = byId.get(runtimeId)!
          return { versionNo, releaseName, batch, item }
        }),
      total: uses.named.length,
      page: window.page,
      pageSize: size,
      /** in rounds this person may not open */
      elsewhere: uses.elsewhere([...byId.keys()]),
    }
  })
  return { usesOf, listUses }
})

export type Uses = Effect.Success<ReturnType<typeof makeUses>>
