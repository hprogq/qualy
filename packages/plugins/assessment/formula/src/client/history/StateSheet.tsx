import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { MoreHorizontalIcon } from 'lucide-react'
import { SourceView } from '../code/SourceView.tsx'
import type { LanguageState } from '../language/use-language.ts'
import { PanelHead } from '../workbench/PanelHead.tsx'
import { ChangesView } from './ChangesView.tsx'
import { ScoresPanel } from './ScoresPanel.tsx'
import { UsesPanel, useUses } from './UsesPanel.tsx'
import { useScores, type Frozen } from './use-scores.ts'
import * as m from '#messages'

// One state of a formula: what it changed in the one before it, what the draft
// has changed in it since, and the whole of it; and beside that what it all
// comes to on the examples, and where it is at work.

const TWO = '@container state (min-width: 820px)'

const styles = stylex.create({
  sheet: {
    containerType: 'inline-size',
    containerName: 'state',
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
  },
  head: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 8,
    paddingBlock: '18px 15px',
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
  },
  title: {
    minWidth: 0,
    maxWidth: '100%',
    margin: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: { default: 22, [breakpoints.phone]: 20 },
    lineHeight: { default: '36px', [breakpoints.phone]: '30px' },
    fontWeight: 600,
    letterSpacing: '-0.015em',
  },
  about: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 160,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  keys: { display: 'flex', flexShrink: 0, alignItems: 'center', gap: 8, marginInlineStart: 'auto' },
  two: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: { default: 'column', [TWO]: 'row' },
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
    width: { default: '100%', [TWO]: 392 },
    maxWidth: { default: null, [TWO]: '42%' },
    height: { default: '40%', [TWO]: 'auto' },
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
  getsHead: { paddingInline: '24px 14px' },
  body: { minHeight: 0, flexGrow: 1, overflow: 'auto', overscrollBehavior: 'contain' },
  waiting: { display: 'flex', flexDirection: 'column', gap: 12, padding: '20px 28px' },
})

/** which other state it is held against; `whole`: against none */
type View = 'before' | 'draft' | 'whole'

export interface ShownState {
  /** what the page calls it */
  readonly title: string
  /** what its author said of it */
  readonly about?: string | null
  /** short enough for a column's head */
  readonly column: string
  /** undefined until it was read */
  readonly content: Frozen | null | undefined
  readonly error: unknown
  readonly retry: () => void
  /** the version it is, where it is one: only those are used by anything */
  readonly versionNo: number | null
  readonly isDraft: boolean
}

export function StateSheet({
  functionId,
  language,
  languageId,
  shown,
  titled,
  before,
  draft,
  acts,
}: {
  readonly functionId: string
  readonly language: LanguageState
  readonly languageId: string
  readonly shown: ShownState
  /** left out where the page over it says what it is */
  readonly titled: boolean
  /** the state there was before it, by what the page calls it; null for the first there is */
  readonly before: {
    readonly name: string
    readonly column: string
    readonly content: Frozen | null | undefined
  } | null
  readonly draft: Frozen
  readonly acts: {
    readonly onRestore: (() => void) | null
    readonly restoring: boolean
    readonly onEdit: (() => void) | null
    readonly onShare: (() => void) | null
    readonly onDownload: (() => void) | null
    readonly onRename: (() => void) | null
    readonly onFacts: (() => void) | null
  }
}) {
  const loadFailure = useLoadFailure()
  const views: readonly View[] = [
    ...(before === null ? [] : ['before' as const]),
    ...(shown.isDraft ? [] : ['draft' as const]),
    'whole',
  ]
  const [asked, setAsked] = useState<View | null>(null)
  const view =
    asked !== null && views.includes(asked) ? asked : before === null ? 'whole' : 'before'
  const [side, setSide] = useState<'scores' | 'uses'>('scores')
  const uses = useUses(functionId, shown.versionNo, 1)
  const pair =
    view === 'before'
      ? { from: before?.content, to: shown.content }
      : view === 'draft'
        ? { from: shown.content, to: draft }
        : { from: null, to: shown.content }
  const scores = useScores(language, pair.from ?? null, pair.to ?? null)
  const panel = shown.versionNo === null ? 'scores' : side
  const waiting = (
    <div role="status" {...stylex.props(styles.waiting)}>
      {['34%', '58%', '46%', '66%', '40%', '52%'].map((width, index) => (
        <Skeleton key={index} height={11} width={width} radius={4} />
      ))}
    </div>
  )
  return (
    <div data-testid="formula-state-sheet" {...stylex.props(styles.sheet)}>
      <header {...stylex.props(styles.head)}>
        {titled && (
          <h2 title={shown.title} {...stylex.props(styles.title)}>
            {shown.title}
          </h2>
        )}
        <span title={shown.about ?? undefined} {...stylex.props(styles.about)}>
          {shown.about}
        </span>
        <span {...stylex.props(styles.keys)}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                data-testid="formula-state-more"
                aria-label={m.editor_moreActions()}
              >
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {acts.onRename !== null && (
                <DropdownMenuItem onSelect={acts.onRename}>
                  {m.editor_detailsOpen()}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                disabled={acts.onDownload === null}
                onSelect={() => acts.onDownload?.()}
              >
                {m.history_downloadCode()}
              </DropdownMenuItem>
              {acts.onFacts !== null && (
                <DropdownMenuItem onSelect={acts.onFacts}>
                  {shown.versionNo === null ? m.state_factsSave() : m.state_facts()}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {acts.onShare !== null && (
            <Button variant="outline" data-testid="formula-state-share" onClick={acts.onShare}>
              {m.sharing_manage()}
            </Button>
          )}
          {acts.onRestore !== null && (
            <Button
              variant="outline"
              data-testid="formula-state-restore"
              disabled={acts.restoring || shown.content === undefined}
              onClick={acts.onRestore}
            >
              {m.state_restore()}
            </Button>
          )}
          {acts.onEdit !== null && (
            <Button variant="outline" onClick={acts.onEdit}>
              {m.state_toDraft()}
            </Button>
          )}
        </span>
      </header>
      {shown.error !== null ? (
        <LoadFailure
          size="section"
          failure={loadFailure.of(shown.error, {
            missing: [
              'ASSESSMENT_FORMULA_DRAFT_REVISION_NOT_FOUND',
              'ASSESSMENT_FORMULA_VERSION_NOT_FOUND',
            ],
            copy: {
              missing: { title: m.history_goneTitle(), description: m.history_onlyKept() },
            },
          })}
          onRetry={shown.retry}
        />
      ) : (
        <div {...stylex.props(styles.two)}>
          <section {...stylex.props(styles.says)}>
            <PanelHead
              label={m.state_views()}
              on={view}
              onTab={setAsked}
              tabs={views.map((key) => ({
                key,
                label:
                  key === 'before'
                    ? before!.name
                    : key === 'draft'
                      ? m.state_compareDraft()
                      : m.state_whole(),
              }))}
            />
            <div {...stylex.props(styles.body)}>
              {pair.to === undefined || pair.to === null || pair.from === undefined ? (
                waiting
              ) : pair.from === null ? (
                <SourceView
                  source={pair.to.source}
                  language={languageId}
                  aria-label={m.state_whole()}
                  data-testid="formula-state-source"
                />
              ) : (
                <ChangesView before={pair.from} after={pair.to} language={languageId} />
              )}
            </div>
          </section>
          <section {...stylex.props(styles.gets)}>
            <PanelHead
              label={m.score_moves()}
              on={panel}
              onTab={setSide}
              xstyle={styles.getsHead}
              tabs={[
                view === 'whole'
                  ? { key: 'scores', label: m.editor_tests(), count: scores.rows.length }
                  : { key: 'scores', label: m.score_moves(), count: scores.moved },
                ...(shown.versionNo === null
                  ? []
                  : [
                      {
                        key: 'uses' as const,
                        label: m.uses_title(),
                        count:
                          uses.data === undefined
                            ? undefined
                            : uses.data.total + uses.data.elsewhere,
                      },
                    ]),
              ]}
            />
            {panel === 'uses' ? (
              <UsesPanel functionId={functionId} versionNo={shown.versionNo} />
            ) : pair.to === undefined || pair.from === undefined ? (
              waiting
            ) : (
              <ScoresPanel
                scores={scores}
                names={
                  view === 'before'
                    ? [before!.column, shown.column]
                    : view === 'draft'
                      ? [shown.column, m.state_draftColumn()]
                      : [shown.column]
                }
              />
            )}
          </section>
        </div>
      )}
    </div>
  )
}
