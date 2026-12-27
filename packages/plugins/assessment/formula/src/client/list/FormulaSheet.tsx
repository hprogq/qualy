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
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { displayTitle, inputOrder, kindOf, type NormalizedInputSchema } from '@qualy/value-schema'
import { useList, useLocale } from '@qualy/web-i18n'
import {
  LoadFailure,
  PageLink,
  useApi,
  useApiMutation,
  useApiQuery,
  useLoadFailure,
  usePageNavigate,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { ChevronRightIcon, CopyIcon, MoreHorizontalIcon } from 'lucide-react'
import type { FormulaDetail, ListedFormula } from '../../api.ts'
import { formulaApi } from '../api.ts'
import { CodeLines, Line, linesOf } from '../code/CodeLines.tsx'
import { useSourceInk } from '../code/use-source-ink.ts'
import { contentOf, isBlank } from '../draft/content.ts'
import { forgetFormulaLocally } from '../draft/local-store.ts'
import { UsesPanel } from '../history/UsesPanel.tsx'
import { releaseWords } from '../history/Course.tsx'
import { useCompilation } from '../language/use-compilation.ts'
import { languageClient, useFormulaLanguage } from '../language/use-language.ts'
import { useOutcomes } from '../language/use-outcomes.ts'
import { useShortWhen } from '../library/library-styles.ts'
import { constraintRules } from '../words/constraint-words.ts'
import { kindWords } from '../words/kind-words.ts'
import { refusalWords } from '../words/refusal-words.ts'
import { standingOf } from '../workbench/draft-standing.ts'
import { FormulaDetailsDialog } from '../workbench/FormulaDetailsDialog.tsx'
import { IconKey } from '../workbench/IconKey.tsx'
import { PanelHead } from '../workbench/PanelHead.tsx'
import { VerdictLine } from '../workbench/WorkHead.tsx'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import { formulaRead } from './reads.ts'
import { StandingTag } from './standing.tsx'
import * as m from '#messages'

// One formula among the others, to be read: its code, and beside it what it
// has to be told, what was published of it and where it is at work. It is
// written on in a page of its own.

const TWO = '@container folio (min-width: 1040px)'

const styles = stylex.create({
  two: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: { default: 'column', [TWO]: 'row' },
    fontSize: 14,
    lineHeight: '22px',
  },
  says: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    flexDirection: 'column',
  },
  gets: {
    display: 'flex',
    boxSizing: 'border-box',
    width: { default: '100%', [TWO]: 468 },
    maxWidth: { default: null, [TWO]: '46%' },
    height: { default: '44%', [TWO]: 'auto' },
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    borderInlineStartWidth: { default: 0, [TWO]: 1 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    borderTopWidth: { default: 1, [TWO]: 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
  },
  codeHead: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 46,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingInline: '28px 14px',
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  codeTitle: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  code: { minHeight: 0, flexGrow: 1, overflow: 'auto', overscrollBehavior: 'contain' },
  none: { margin: 0, padding: '14px 28px', fontSize: 13, color: tokens.mutedForeground },
  getsHead: { paddingInline: { default: '28px 14px', [TWO]: '24px 14px' } },
  scroll: {
    minHeight: 0,
    flexGrow: 1,
    margin: 0,
    padding: 0,
    overflowY: 'auto',
    listStyle: 'none',
  },
  given: {
    display: 'grid',
    minHeight: 42,
    gridTemplateColumns: 'minmax(0, 1.05fr) minmax(0, 1.15fr) minmax(0, 1.2fr)',
    alignItems: 'center',
    gap: 12,
    marginInline: { default: 28, [TWO]: 24 },
    paddingBlock: 6,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  title: { fontWeight: 500 },
  key: { fontSize: 12.5, color: tokens.mutedForeground },
  rules: { color: tokens.surfaceMutedForeground },
  release: {
    display: 'flex',
    minHeight: 56,
    alignItems: 'center',
    gap: 12,
    marginInline: { default: 28, [TWO]: 24 },
    paddingBlock: 8,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    color: 'inherit',
    textDecoration: 'none',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    borderRadius: { default: null, ':focus-visible': 6 },
  },
  releaseWords: { minWidth: 0, flexGrow: 1 },
  releaseName: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
    textDecorationLine: { default: 'none', [stylex.when.ancestor(':hover')]: 'underline' },
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 30%, transparent)`,
    textUnderlineOffset: 3,
  },
  releaseUnder: {
    display: 'block',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  when: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  onward: { flexShrink: 0, color: tokens.mutedForeground },
  waiting: { display: 'flex', flexDirection: 'column', gap: 14, padding: '20px 28px' },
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

function Parameters({ parameters }: { readonly parameters: NormalizedInputSchema }) {
  const locale = useLocale()
  const list = useList()
  const names = inputOrder(parameters)
  if (names.length === 0) return <p {...stylex.props(styles.none)}>{m.parameters_empty()}</p>
  return (
    <ul data-testid="formula-parameters" {...stylex.props(styles.scroll)}>
      {names.map((name) => {
        const schema = parameters.properties[name]!
        const kind = kindOf(schema)
        const rules = constraintRules(schema, locale, true)
        const words =
          kind === 'choice'
            ? list(rules)
            : kind === 'boolean'
              ? kindWords(kind)
              : [kindWords(kind), ...rules.slice(0, 1)].join(m.words_and())
        return (
          <li key={name} {...stylex.props(styles.given)}>
            <span
              title={displayTitle(schema, name, locale)}
              {...stylex.props(styles.cut, styles.title)}
            >
              {displayTitle(schema, name, locale)}
            </span>
            <span title={name} {...stylex.props(w.code, styles.cut, styles.key)}>
              {name}
            </span>
            <span title={words} {...stylex.props(styles.cut, styles.rules)}>
              {words}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function Releases({ functionId, count }: { readonly functionId: string; readonly count: number }) {
  const query = useApiQuery(formulaApi)
  const locale = useLocale()
  const when = useShortWhen()
  const read = useQuery({
    ...query.assessmentFormula.listFormulaVersions.queryOptions({
      params: { functionId },
      query: { page: '1', limit: '50' },
    }),
    enabled: count > 0,
  })
  if (count === 0) return <p {...stylex.props(styles.none)}>{m.editor_versionsEmpty()}</p>
  return (
    <ul data-testid="formula-versions" {...stylex.props(styles.scroll)}>
      {(read.data?.items ?? []).map((version) => (
        <li key={version.versionId}>
          <PageLink
            page="assessment-formula/editor"
            params={{ functionId }}
            search={{ view: `release-${String(version.versionNo)}` }}
            className={stylex.props(styles.release, stylex.defaultMarker()).className}
          >
            <span {...stylex.props(styles.releaseWords)}>
              <span {...stylex.props(styles.releaseName)}>{version.releaseName}</span>
              <span {...stylex.props(styles.releaseUnder)}>{releaseWords(version)}</span>
            </span>
            <span {...stylex.props(styles.when)}>{when(version.publishedAt, locale)}</span>
            <ChevronRightIcon size={16} aria-hidden {...stylex.props(styles.onward)} />
          </PageLink>
        </li>
      ))}
    </ul>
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
  const read = useQuery(
    query.assessmentFormula.getFormulaFunction.queryOptions(formulaRead(functionId)),
  )
  const formula = read.data?.function
  const client = languageClient(useFormulaLanguage(formula?.draft.language ?? ''))
  const source = formula?.draft.source ?? ''
  const ink = useSourceInk(source, client)
  const lines = useMemo(() => linesOf(source), [source])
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

  const absent = loadFailure.subject(read, {
    missing: ['ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND'],
    copy: { missing: { title: m.editor_goneTitle(), description: m.editor_goneHint() } },
  })
  if (absent !== null) {
    return (
      <LoadFailure
        failure={absent}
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
  const copy = () => {
    void navigator.clipboard
      ?.writeText(source)
      .then(() => toast.success(m.release_copied()))
      .catch(() => toast.error(m.release_copyFailed()))
  }
  const download = () => {
    const filename = fileNameOf([name], `.${client?.extension ?? 'txt'}`)
    downloadText({ filename, text: source, type: 'text/plain;charset=utf-8' })
    toast.success(m.editor_downloaded({ file: filename }))
  }
  const waiting = (
    <div role="status" {...stylex.props(styles.waiting)}>
      {['42%', '66%', '54%', '70%', '38%'].map((width, index) => (
        <Skeleton key={index} height={11} width={width} radius={4} />
      ))}
    </div>
  )
  return (
    <>
      <FolioHead
        ruled
        page={m.list_title()}
        title={
          <span {...stylex.props(styles.named)}>
            <span {...stylex.props(styles.cut)}>{name}</span>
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
      <div {...stylex.props(styles.two)}>
        <section aria-label={m.editor_source()} {...stylex.props(styles.says)}>
          <div {...stylex.props(styles.codeHead)}>
            <h3 {...stylex.props(styles.codeTitle)}>{m.editor_source()}</h3>
            <IconKey label={m.list_copyCode()} disabled={isBlank(source)} onClick={copy}>
              <CopyIcon size={16} aria-hidden />
            </IconKey>
          </div>
          <div data-testid="formula-source" {...stylex.props(styles.code)}>
            {formula === undefined ? (
              waiting
            ) : isBlank(source) ? (
              <p {...stylex.props(styles.none)}>{m.trial_blank()}</p>
            ) : (
              <CodeLines aria-label={m.editor_source()}>
                {lines.map((text, index) => (
                  <Line key={index} number={index + 1} text={text} ink={ink?.[index]} />
                ))}
              </CodeLines>
            )}
          </div>
        </section>
        <section {...stylex.props(styles.gets)}>
          <PanelHead<Side>
            label={m.list_about()}
            on={side}
            onTab={setSide}
            xstyle={styles.getsHead}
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
            waiting
          ) : side === 'versions' ? (
            <Releases functionId={functionId} count={read.data.versionCount} />
          ) : (
            <Parameters parameters={formula.draft.parameters} />
          )}
        </section>
      </div>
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
