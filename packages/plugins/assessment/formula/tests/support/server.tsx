import type { LanguageAnswer, LanguageQuestion } from '@qualy/sandbox/language'
import { Effect } from 'effect'
import type { FormulaContent } from '../../src/content.ts'
import type {
  FormulaDetail,
  FormulaHistoryEntry,
  FormulaRevisionDetail,
  FormulaUse,
  FormulaVersionDetail,
  ListedFormula,
} from '../../src/api.ts'
import { formulaChanges } from '../../src/changes.ts'
import { PLAIN, compilePlain } from '../../src/testkit/plain.ts'
import { apiError } from './screen.tsx'
import { EXAMPLES, PARAMETERS, SOURCE } from './language.tsx'

// One formula on a server that is only there in name: it keeps what it is
// sent and answers with what it keeps, and a test may put anything in between.

export const AUTHOR = '01920000-0000-7000-8000-0000000000a1'
const NOW = '2026-09-01T02:00:00.000Z'

/** a formula of its own for every test: the page keeps unsaved edits in the browser by it */
let formulas = 0
const nextId = () => {
  // a file has the browser's storage in common with the ones run before it
  const run = Date.now().toString(16).padStart(12, '0')
  return `${run.slice(0, 8)}-${run.slice(8, 12)}-7000-8000-${String(++formulas).padStart(12, '0')}`
}

export const CONTENT: FormulaContent = {
  language: PLAIN.id,
  source: SOURCE,
  parameters: PARAMETERS,
  examples: EXAMPLES,
}

type Draft = { source: string; parameters: unknown; examples: FormulaContent['examples'] }

/** the program of a text, as it travels; a text that is none has none */
const programIn = ({ source, parameters }: Pick<FormulaContent, 'source' | 'parameters'>) =>
  btoa(String.fromCharCode(...(compilePlain({ source, parameters }).program ?? [])))

const page = <T,>(items: readonly T[]) => ({ items, total: items.length, page: 1, pageSize: 50 })

export const formulaServer = (
  given: Partial<FormulaDetail> & { readonly draft?: FormulaContent } = {},
) => {
  let formula: FormulaDetail = {
    id: nextId(),
    name: '获奖计分',
    description: null,
    authorUserId: AUTHOR,
    status: 'active',
    draftRevision: 3,
    detailsRevision: 1,
    latestVersionNo: null,
    latestReleaseName: null,
    updatedAt: NOW,
    draft: CONTENT,
    ...given,
  }
  const versions: FormulaVersionDetail[] = []
  const revisions: FormulaRevisionDetail[] = []
  /** which save each version was published from, by its number */
  const publishedFrom = new Map<number, number>()
  const uses: FormulaUse[] = []
  /** every request that changes something, in the order it came */
  const wrote: { readonly to: string; readonly payload: unknown }[] = []
  /** what answers in place of the server, by the request's name, once each */
  const instead = new Map<string, (request: never) => Effect.Effect<unknown, unknown>>()
  let missing = false
  /** what the language's own tools say to a question; nothing unless a test says so */
  let help: (asked: LanguageQuestion, source: string) => LanguageAnswer['found'] | undefined = () =>
    undefined

  const move = (draft: Draft, revision = formula.draftRevision + 1) => {
    formula = {
      ...formula,
      draftRevision: revision,
      draft: { ...formula.draft, ...draft } as FormulaDetail['draft'],
    }
    return formula
  }
  const answers =
    <Request,>(name: string, answer: (request: Request) => unknown, writes = false) =>
    (request: Request) =>
      Effect.suspend(() => {
        if (writes) wrote.push({ to: name, payload: (request as { payload?: unknown }).payload })
        const other = instead.get(name)
        if (other !== undefined) {
          instead.delete(name)
          return other(request as never)
        }
        const found = answer(request)
        return Effect.isEffect(found) ? (found as Effect.Effect<unknown>) : Effect.succeed(found)
      })
  const notFound = () => Effect.fail(apiError('ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND'))
  const read = <T,>(rows: readonly T[], found: T | undefined, tag: string) =>
    found === undefined ? Effect.fail(apiError(tag)) : found

  const published = (more: Partial<FormulaVersionDetail> = {}): FormulaVersionDetail => {
    const versionNo = versions.length + 1
    const version: FormulaVersionDetail = {
      ...formula.draft,
      versionId: `01930000-0000-7000-8000-${String(versionNo).padStart(12, '0')}`,
      versionNo,
      releaseName: `规则 ${String(versionNo)}`,
      releaseNotes: null,
      metadataRevision: 1,
      publishedBy: AUTHOR,
      publishedByName: '林知远',
      publishedAt: NOW,
      contentSha256: 'c'.repeat(64),
      programSha256: 'd'.repeat(64),
      toolchain: { plain: '1' },
      exampleReport: formula.draft.examples.map(({ name, expected }) => ({
        name,
        expected,
        outcome: 'amount' as const,
        amount: expected,
      })),
      metadataUpdatedAt: null,
      metadataUpdatedBy: null,
      metadataUpdatedByName: null,
      ...more,
      program: programIn({ ...formula.draft, ...more }),
    }
    versions.push(version)
    publishedFrom.set(version.versionNo, revisions.length)
    formula = {
      ...formula,
      latestVersionNo: version.versionNo,
      latestReleaseName: version.releaseName,
    }
    return version
  }
  const history = (): readonly FormulaHistoryEntry[] =>
    revisions
      .map((revision, at): FormulaHistoryEntry => {
        const before = revisions[at - 1]
        return {
          ...revision,
          changes: before === undefined ? null : formulaChanges(before, revision),
          versions: versions.filter(({ versionNo }) => publishedFrom.get(versionNo) === at + 1),
        }
      })
      .toReversed()
  /** as its author's list has it */
  const listed = (): ListedFormula => {
    const last = versions.at(-1)
    return {
      ...formula,
      parameters: formula.draft.parameters,
      standing:
        last === undefined
          ? 'unpublished'
          : formulaChanges(last, formula.draft).code === 0
            ? 'same'
            : 'ahead',
      uses: { count: uses.length, names: uses.map(({ item }) => item.title) },
    }
  }
  return {
    get id() {
      return formula.id
    },
    get now() {
      return formula
    },
    versions,
    revisions,
    uses,
    wrote,
    /** the draft saved from somewhere else */
    saveElsewhere: (draft: Partial<Draft>) => move({ ...formula.draft, ...draft }),
    helpsWith: (answer: typeof help) => {
      help = answer
    },
    /** it is deleted, or taken away from its reader */
    takeAway: () => {
      missing = true
    },
    /** the next answer to one request, in place of the server's own */
    answerOnce: (name: string, answer: () => Effect.Effect<unknown, unknown>) =>
      instead.set(name, answer),
    published,
    revision: (more: Partial<FormulaRevisionDetail> = {}): FormulaRevisionDetail => {
      const revision: FormulaRevisionDetail = {
        ...formula.draft,
        revisionNo: revisions.length + 1,
        origin: 'saved',
        savedBy: AUTHOR,
        savedByName: '林知远',
        savedAt: NOW,
        sourceVersion: null,
        sourceDraftRevisionNo: null,
        ...more,
      }
      revisions.push(revision)
      return revision
    },
    client: {
      getFormulaFunction: answers('getFormulaFunction', () =>
        missing
          ? notFound()
          : { function: formula, versionCount: versions.length, copiedFrom: null },
      ),
      updateFormulaDraft: answers(
        'updateFormulaDraft',
        ({
          payload,
        }: {
          payload: { draft?: Draft; name?: string; description?: string | null }
        }) => {
          if (payload.name !== undefined) {
            formula = {
              ...formula,
              name: payload.name,
              description: payload.description ?? null,
              detailsRevision: formula.detailsRevision + 1,
            }
          }
          return { function: payload.draft === undefined ? formula : move(payload.draft) }
        },
        true,
      ),
      restoreFormulaDraft: answers(
        'restoreFormulaDraft',
        ({
          payload: { from },
        }: {
          payload: { from: { versionNo: number } | { revisionNo: number } }
        }) => ({
          function: move(
            ('versionNo' in from
              ? versions.find((one) => one.versionNo === from.versionNo)
              : revisions.find((one) => one.revisionNo === from.revisionNo))!,
          ),
        }),
        true,
      ),
      publishFormulaVersion: answers(
        'publishFormulaVersion',
        ({ payload }: { payload: { releaseName: string; releaseNotes?: string } }) => ({
          version: published({
            releaseName: payload.releaseName,
            releaseNotes: payload.releaseNotes ?? null,
          }),
        }),
        true,
      ),
      setFormulaFunctionStatus: answers(
        'setFormulaFunctionStatus',
        ({ payload: { status } }: { payload: { status: 'active' | 'archived' } }) => {
          formula = { ...formula, status }
          return { function: formula }
        },
        true,
      ),
      deleteFormulaFunction: answers(
        'deleteFormulaFunction',
        () => {
          missing = true
          return { deleted: true }
        },
        true,
      ),
      listFormulaVersions: answers('listFormulaVersions', () => page(versions.toReversed())),
      getFormulaVersion: answers(
        'getFormulaVersion',
        ({ params: { versionNo } }: { params: { versionNo: string } }) => {
          const found = read(
            versions,
            versions.find((one) => String(one.versionNo) === versionNo),
            'ASSESSMENT_FORMULA_VERSION_NOT_FOUND',
          )
          return Effect.isEffect(found) ? found : { version: found }
        },
      ),
      updateFormulaVersionInfo: answers(
        'updateFormulaVersionInfo',
        ({
          params: { versionNo },
          payload,
        }: {
          params: { versionNo: string }
          payload: { releaseName: string; releaseNotes: string | null }
        }) => {
          const at = versions.findIndex((one) => String(one.versionNo) === versionNo)
          versions[at] = {
            ...versions[at]!,
            releaseName: payload.releaseName,
            releaseNotes: payload.releaseNotes,
            metadataRevision: versions[at]!.metadataRevision + 1,
          }
          return { version: versions[at] }
        },
        true,
      ),
      listFormulaHistory: answers('listFormulaHistory', () => ({
        items: history(),
        nextCursor: null,
      })),
      listFormulaUses: answers(
        'listFormulaUses',
        ({ query }: { query: { versionNo?: string } }) => ({
          ...page(
            uses.filter(
              ({ versionNo }) =>
                query.versionNo === undefined || String(versionNo) === query.versionNo,
            ),
          ),
          elsewhere: 0,
        }),
      ),
      listFormulaFunctions: answers(
        'listFormulaFunctions',
        ({ query }: { query: { status?: string } }) =>
          page(query.status === undefined || query.status === formula.status ? [listed()] : []),
      ),
      createFormulaFunction: answers(
        'createFormulaFunction',
        ({ payload }: { payload: { name: string; description?: string } }) => {
          formula = { ...formula, name: payload.name, description: payload.description ?? null }
          return { function: formula }
        },
        true,
      ),
      tryFormula: answers('tryFormula', () =>
        Effect.fail(apiError('ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE')),
      ),
      getFormulaDraftRevision: answers(
        'getFormulaDraftRevision',
        ({ params: { revisionNo } }: { params: { revisionNo: string } }) => {
          const found = read(
            revisions,
            revisions.find((one) => String(one.revisionNo) === revisionNo),
            'ASSESSMENT_FORMULA_DRAFT_REVISION_NOT_FOUND',
          )
          return Effect.isEffect(found) ? found : { revision: found }
        },
      ),
      getFormulaVersionSharing: answers('getFormulaVersionSharing', () => ({
        scopes: [],
        token: 'token-1',
      })),
      listFormulaShareOptions: answers('listFormulaShareOptions', () => ({
        nodes: [],
        truncated: false,
      })),
      askFormulaLanguage: answers(
        'askFormulaLanguage',
        ({
          payload: { source, question },
        }: {
          payload: { source: string; question: LanguageQuestion }
        }) => {
          const found = help(question, source)
          return found === undefined
            ? Effect.fail(apiError('ASSESSMENT_FORMULA_HELP_UNAVAILABLE'))
            : { ask: question.ask, found }
        },
      ),
    },
  }
}

export type FormulaServer = ReturnType<typeof formulaServer>
