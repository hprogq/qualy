import * as stylex from '@stylexjs/stylex'
import { ChartLineIcon, PanelRightOpenIcon, TableIcon } from 'lucide-react'
import { useWhen } from '@qualy/web-runtime/when'
import { Button } from '@qualy/ui/button'
import { FolioHead, FolioSheet } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLead } from '../../round-claims/use-lead.ts'
import type { ItemDto } from '../../entry/model.ts'
import type { ItemOptions } from '../options.ts'
import type { Ask } from '../paper/asks.ts'
import { Fact, Facts } from '../paper/Facts.tsx'
import { CountsIn, HeadLink } from '../paper/GroupSheet.tsx'
import { StandingTag } from '../paper/Marks.tsx'
import type { PaperEdits } from '../paper/use-edits.ts'
import type { PaperWork } from '../paper/use-paper.ts'
import { byWords, countWords, foldWords, isAutomatic, nameOf } from '../paper/words.ts'
import type { PreviewDesk } from '../preview/use-preview.ts'
import type { PaperGo } from '../use-place.ts'
import { QuestionMenu } from './QuestionMenu.tsx'
import { SheetName, SheetSplit } from './SheetSplit.tsx'
import { useQuestionParts } from './use-question-parts.tsx'
import * as m from '#messages'

// One question of the round, to be read: how a record of it turns into points,
// what is asked for it and what it is judged by at the left, the way it goes
// and how it stands at the right. It is changed on pages of its own.

const styles = stylex.create({
  keys: { gap: 6, paddingInline: 10 },
  glyph: { width: 15, height: 15 },
  count: { fontWeight: 400, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  stopped: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 14,
    rowGap: 4,
    paddingBlock: 12,
    paddingInline: 28,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 14,
    lineHeight: '22px',
    backgroundColor: tokens.surfaceInset,
  },
  stoppedWord: { flexShrink: 0, fontWeight: 600 },
  why: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: 200, overflowWrap: 'anywhere' },
  by: { flexShrink: 0, fontSize: 13, color: tokens.surfaceMutedForeground },
})

/** who files it, how many somebody may make, how those add up, and where the points go */
export function QuestionFacts({ work, item }: { work: PaperWork; item: ItemDto }) {
  const automatic = isAutomatic(item)
  const fold = foldWords(item)
  return (
    <Facts>
      <Fact>{byWords(item)}</Fact>
      {!automatic && <Fact>{countWords(item)}</Fact>}
      {!automatic && fold !== null && <Fact>{fold}</Fact>}
      <CountsIn work={work} groupId={item.scoreGroupId} />
    </Facts>
  )
}

/** that it is out of use, and why that is */
export function StoppedLine({
  work,
  item,
  xstyle,
}: {
  work: PaperWork
  item: ItemDto
  xstyle?: stylex.StyleXStyles
}) {
  const { moment } = useWhen()
  const stopped = work.standing.get(item.id)?.stopped
  if (item.status !== 'voided') return null
  const by =
    stopped == null
      ? ''
      : [stopped.by, moment(Date.parse(stopped.at))].filter(Boolean).join(m.question_and())
  return (
    <div role="status" data-testid="question-stopped" {...stylex.props(styles.stopped, xstyle)}>
      <span {...stylex.props(styles.stoppedWord)}>{m.items_statusVoided()}</span>
      <span {...stylex.props(styles.why)}>{item.voidReason}</span>
      <span {...stylex.props(styles.by)}>{by}</span>
    </div>
  )
}

export function QuestionSheet({
  work,
  go,
  ask,
  edits,
  item,
  options,
  preview,
}: {
  work: PaperWork
  go: PaperGo
  ask: Ask
  edits: PaperEdits
  item: ItemDto
  options: ItemOptions
  preview: PreviewDesk
}) {
  const { main, side } = useQuestionParts({ work, go, ask, item, options })
  const lead = useLead('items')
  const name = nameOf(item.title)
  const standing = work.standing.get(item.id)
  const used = item.status !== 'draft'
  const fixed = work.closed || item.status === 'voided'
  return (
    <FolioSheet label={name}>
      <FolioHead
        page={m.items_tab()}
        title={<SheetName>{name}</SheetName>}
        note={<StandingTag question={{ item }} />}
        contentsLabel={m.paper_contents()}
        ruled
        keys={
          <>
            {used && !isAutomatic(item) && (
              <HeadLink
                page="assessment/batch-claims"
                batchId={work.batchId}
                search={{ item: item.id, ...lead }}
                icon={TableIcon}
              >
                {m.records_tab()}
                {standing !== undefined && (
                  <span {...stylex.props(styles.count)}>{standing.claims.toLocaleString()}</span>
                )}
              </HeadLink>
            )}
            {used && (
              <HeadLink
                page="assessment/batch-statistics"
                batchId={work.batchId}
                search={{ tab: 'items', item: item.id }}
                icon={ChartLineIcon}
              >
                {m.statistics_title()}
              </HeadLink>
            )}
            {preview.open !== true && (
              <Button
                variant="ghost"
                aria-expanded={false}
                data-testid="preview-open"
                onClick={() => preview.setOpen(true)}
                className={stylex.props(styles.keys).className}
              >
                <PanelRightOpenIcon aria-hidden {...stylex.props(styles.glyph)} />
                {m.preview_open()}
              </Button>
            )}
            <QuestionMenu {...{ work, ask, edits, item }} />
            <Button data-testid="question-setup" onClick={() => go.toSetup(item.id)}>
              {fixed ? m.paper_seeSetup() : m.paper_setup()}
            </Button>
          </>
        }
      >
        <QuestionFacts work={work} item={item} />
      </FolioHead>
      <StoppedLine work={work} item={item} />
      <SheetSplit side={side}>{main}</SheetSplit>
    </FolioSheet>
  )
}
