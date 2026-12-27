import * as stylex from '@stylexjs/stylex'
import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { downloadText, fileNameOf } from '@qualy/ui/download'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { FolioHead } from '@qualy/ui/folio'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { toast } from '@qualy/ui/toast'
import { useLocale } from '@qualy/web-i18n'
import {
  LoadFailure,
  numberedPages,
  PageLink,
  useApi,
  useApiMutation,
  useApiQuery,
  useLoadFailure,
  usePageNavigate,
  useRunApi,
  isRecordId,
} from '@qualy/web-runtime'
import { useInfiniteQuery, useQuery } from '@qualy/web-runtime/query'
import { ChevronRightIcon, MoreHorizontalIcon } from 'lucide-react'
import type { FormulaDetail, ListedFormula } from '../../api.ts'
import { formulaApi } from '../api.ts'
import { contentOf, isBlank } from '../draft/content.ts'
import { forgetFormulaLocally } from '../draft/local-store.ts'
import { UsesPanel } from '../history/UsesPanel.tsx'
import { releaseWords } from '../history/history-words.ts'
import { useCompilation } from '../language/use-compilation.ts'
import { languageClient, useFormulaLanguage } from '../language/use-language.ts'
import { useOutcomes } from '../language/use-outcomes.ts'
import { useShortWhen } from '../words/when-words.ts'
import { refusalWords } from '../words/refusal-words.ts'
import { standingOf } from '../workbench/draft-standing.ts'
import { FormulaDetailsDialog } from '../workbench/FormulaDetailsDialog.tsx'
import { PanelHead } from '../workbench/PanelHead.tsx'
import { VerdictLine } from '../workbench/WorkHead.tsx'
import { lineStyles as l } from './line-styles.ts'
import { MoreKey } from './MoreKey.tsx'
import { CodeHalf, Halves, ParameterList, Waiting } from './parts.tsx'
import { formulaRead } from './reads.ts'
import { StandingTag } from './standing.tsx'
import * as m from '#messages'

// One formula among the others, to be read: its code, and beside it what it
// has to be told, what was published of it and where it is at work. It is
// written on in a page of its own.

const styles = stylex.create({
  about: {
    display: { default: 'inline', [breakpoints.phone]: 'none' },
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  named: { display: 'inline-flex', minWidth: 0, alignItems: 'center', gap: 12 },
})

/** as long as somebody looks at one before the next: a formula passed by is not compiled */
const DWELL_MS = 500

/** whether it all comes to what it should, worked out once somebody stays with it */
function DraftVerdict({ formula }: { readonly formula: FormulaDetail }) {
  const [stays, setStays] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setStays(true), DWELL_MS)
    return () => clearTimeout(timer)
  }, [])
  const content = useMemo(() => contentOf(formula.draft, formula.id), [formula])
  const language = useFormulaLanguage(formula.draft.language)
  const compilation = useCompilation(language, stays ? content.source : '', content.parameters)
  const tried = useOutcomes(compilation, content.parameters, content.examples)
  const { verdict } = standingOf(content, compilation, tried)
  return stays && verdict?.tone !== 'working' ? <VerdictLine verdict={verdict} /> : null
}

function Releases({ functionId, count }: { readonly functionId: string; readonly count: number }) {
  const api = useApi(formulaApi)
  const query = useApiQuery(formulaApi)
  const run = useRunApi()
  const locale = useLocale()
  const when = useShortWhen()
  const params = { functionId }
  const read = useInfiniteQuery({
    queryKey: [...query.assessmentFormula.listFormulaVersions.key({ params, query: {} }), 'pages'],
    ...numberedPages,
    queryFn: ({ pageParam }) =>
      run(
        api.assessmentFormula.listFormulaVersions({ params, query: { page: String(pageParam) } }),
      ),
    enabled: count > 0,
  })
  if (count === 0) return <p {...stylex.props(l.none)}>{m.editor_versionsEmpty()}</p>
  return (
    <div {...stylex.props(l.list)}>
      <ul data-testid="formula-versions" {...stylex.props(l.lines)}>
        {(read.data?.pages ?? []).flatMap(({ items }) =>
          items.map((version) => (
            <li key={version.versionId}>
              <PageLink
                page="assessment-formula/editor"
                params={{ functionId }}
                search={{ view: `release-${String(version.versionNo)}` }}
                className={stylex.props(l.line, l.leads, stylex.defaultMarker()).className}
              >
                <span {...stylex.props(l.words)}>
                  <span {...stylex.props(l.name)}>{version.releaseName}</span>
                  <span {...stylex.props(l.under)}>{releaseWords(version)}</span>
                </span>
                <span {...stylex.props(l.when)}>{when(version.publishedAt, locale)}</span>
                <ChevronRightIcon size={16} aria-hidden {...stylex.props(l.onward)} />
              </PageLink>
            </li>
          )),
        )}
      </ul>
      <MoreKey read={read} />
    </div>
  )
}

type Side = 'parameters' | 'versions' | 'uses'

export function FormulaSheet({
  functionId,
  listed,
  onGone,
}: {
  readonly functionId: string
  /** as the contents have it, which is there before the rest */
  readonly listed: ListedFormula | undefined
  /** it was deleted, and something else has to be open */
  readonly onGone: () => void
}) {
  const api = useApi(formulaApi)
  const query = useApiQuery(formulaApi)
  const queryClient = useQueryClient()
  const navigate = usePageNavigate()
  const loadFailure = useLoadFailure()
  const [side, setSide] = useState<Side>('parameters')
  const [renaming, setRenaming] = useState(false)
  const [asking, setAsking] = useState<'archive' | 'delete' | null>(null)
  // an address that cannot name a formula is not asked about
  const shaped = isRecordId(functionId)
  const read = useQuery({
    ...query.assessmentFormula.getFormulaFunction.queryOptions(formulaRead(functionId)),
    enabled: shaped,
  })
  const formula = read.data?.function
  const client = languageClient(useFormulaLanguage(formula?.draft.language ?? ''))
  const source = formula?.draft.source ?? ''
  const refresh = () => queryClient.invalidateQueries({ queryKey: query.assessmentFormula.key() })

  const setStatus = useApiMutation({
    mutationFn: (status: 'active' | 'archived') =>
      api.assessmentFormula.setFormulaFunctionStatus({
        params: { functionId },
        payload: { status },
      }),
    onSuccess: (_answer, status) =>
      toast.success((status === 'archived' ? m.editor_archived : m.editor_unarchived)()),
    onError: (error) => toast.error(refusalWords(error)),
    onSettled: refresh,
  })
  const remove = useApiMutation({
    mutationFn: () =>
      api.assessmentFormula.deleteFormulaFunction({
        params: { functionId },
        query: { expectedDraftRevision: String(formula?.draftRevision ?? 0) },
      }),
    onSuccess: async () => {
      toast.success(m.editor_deleted())
      await forgetFormulaLocally(functionId)
      onGone()
    },
    onError: (error) => toast.error(refusalWords(error)),
    onSettled: refresh,
  })

  const missing = { title: m.editor_goneTitle(), description: m.editor_goneHint() }
  const absent = shaped
    ? loadFailure.subject(read, {
        missing: ['ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND'],
        copy: { missing },
      })
    : loadFailure.missing({ copy: { missing } })
  if (absent !== null) {
    return (
      <LoadFailure
        failure={absent}
        back={{ page: 'assessment-formula/list', label: m.editor_goneBack() }}
        onRetry={() => void read.refetch()}
        retrying={read.isFetching}
      />
    )
  }
  const name = formula?.name ?? listed?.name ?? ''
  const archived = (formula ?? listed)?.status === 'archived'
  const published = (formula ?? listed)?.latestVersionNo ?? null
  const open = (view?: string) =>
    navigate('assessment-formula/editor', {
      params: { functionId },
      ...(view === undefined ? {} : { search: { view } }),
    })
  const download = () => {
    const filename = fileNameOf([name], `.${client?.extension ?? 'txt'}`)
    downloadText({ filename, text: source, type: 'text/plain;charset=utf-8' })
    toast.success(m.editor_downloaded({ file: filename }))
  }
  return (
    <>
      <FolioHead
        ruled
        page={m.list_title()}
        title={
          <span {...stylex.props(styles.named)}>
            <span {...stylex.props(l.cut)}>{name}</span>
            {listed !== undefined && <StandingTag formula={listed} />}
          </span>
        }
        note={
          <span title={formula?.description ?? undefined} {...stylex.props(styles.about)}>
            {formula?.description ?? listed?.description}
          </span>
        }
        contentsLabel={m.list_title()}
        tools={
          <>
            {formula !== undefined && !archived && (
              <DraftVerdict
                key={`${formula.id}/${String(formula.draftRevision)}`}
                formula={formula}
              />
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  data-testid="formula-more"
                  aria-label={m.editor_moreActions()}
                >
                  <MoreHorizontalIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={archived || formula === undefined}
                  onSelect={() => setRenaming(true)}
                >
                  {m.editor_detailsOpen()}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => open('versions')}>
                  {m.history_title()}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={isBlank(source)} onSelect={download}>
                  {m.editor_downloadCurrent()}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {published === null ? (
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={formula === undefined}
                    onSelect={() => setAsking('delete')}
                  >
                    {m.editor_deleteFormula()}
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    onSelect={() => (archived ? setStatus.mutate('active') : setAsking('archive'))}
                  >
                    {(archived ? m.editor_restoreFormula : m.editor_archiveFormula)()}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button data-testid="formula-edit" onClick={() => open()}>
              {archived ? m.list_open() : m.list_edit()}
            </Button>
          </>
        }
      />
      <Halves
        code={<CodeHalf source={formula?.draft.source} client={client} testId="formula-source" />}
      >
        <PanelHead<Side>
          label={m.list_about()}
          on={side}
          onTab={setSide}
          xstyle={l.tabs}
          tabs={[
            {
              key: 'parameters',
              label: m.parameters_label(),
              count: Object.keys((formula?.draft ?? listed)?.parameters.properties ?? {}).length,
            },
            { key: 'versions', label: m.version_label(), count: read.data?.versionCount },
            { key: 'uses', label: m.uses_title(), count: listed?.uses.count },
          ]}
        />
        {side === 'uses' ? (
          <UsesPanel functionId={functionId} versionNo={null} />
        ) : formula === undefined || read.data === undefined ? (
          <Waiting />
        ) : side === 'versions' ? (
          <Releases functionId={functionId} count={read.data.versionCount} />
        ) : (
          <ParameterList parameters={formula.draft.parameters} />
        )}
      </Halves>
      {formula !== undefined && (
        <FormulaDetailsDialog
          open={renaming}
          functionId={functionId}
          draftRevision={formula.draftRevision}
          detailsRevision={formula.detailsRevision}
          name={formula.name}
          description={formula.description}
          onClose={() => setRenaming(false)}
          onSaved={() => void refresh()}
        />
      )}
      <ConfirmDialog
        open={asking !== null}
        title={asking === 'delete' ? m.editor_deleteTitle() : m.editor_archiveTitle()}
        description={
          asking === 'delete' ? m.editor_deleteDescription() : m.editor_archiveDescription()
        }
        confirmLabel={asking === 'delete' ? m.editor_deleteConfirm() : m.editor_archiveConfirm()}
        cancelLabel={m.common_cancel()}
        onConfirm={() => {
          if (asking === 'delete') remove.mutate()
          else setStatus.mutate('archived')
          setAsking(null)
        }}
        onCancel={() => setAsking(null)}
      />
    </>
  )
}
