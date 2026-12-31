import { useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChartLineIcon, EyeIcon, TableIcon } from 'lucide-react'
import { useNavigate } from 'react-router'
import { usePageHref } from '@qualy/web-runtime'
import { Button } from '@qualy/ui/button'
import { FolioFoot, FolioLevel, FolioSheet } from '@qualy/ui/folio'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLead } from '../../round-claims/use-lead.ts'
import { BackToContents } from '../../contents/BackToContents.tsx'
import type { ItemDto } from '../../entry/model.ts'
import type { ItemOptions } from '../options.ts'
import type { Ask } from '../paper/asks.ts'
import { StandingTag } from '../paper/Marks.tsx'
import type { PaperEdits } from '../paper/use-edits.ts'
import type { PaperWork } from '../paper/use-paper.ts'
import { groupNameOf, isAutomatic, nameOf } from '../paper/words.ts'
import type { PreviewDesk } from '../preview/use-preview.ts'
import type { PaperGo } from '../use-place.ts'
import { QuestionMenu } from './QuestionMenu.tsx'
import { QuestionFacts, StoppedLine } from './QuestionSheet.tsx'
import { useQuestionParts } from './use-question-parts.tsx'
import { questionSheet } from './shape.stylex.ts'
import * as m from '#messages'

// One question in the hand: a page under the list, all of it one under
// another, and what is done with it where the thumb is.

const styles = stylex.create({
  head: { paddingBlock: '16px 14px', paddingInline: layout.pageGutter },
  title: {
    margin: 0,
    fontSize: 22,
    lineHeight: '30px',
    fontWeight: 600,
    letterSpacing: '-0.015em',
    overflowWrap: 'anywhere',
  },
  tag: { display: 'inline-flex', marginBlock: '6px 0' },
  facts: { marginBlockStart: 8 },
  stopped: { paddingInline: layout.pageGutter },
  body: {
    containerType: 'inline-size',
    containerName: questionSheet.name,
    paddingBlock: '20px 34px',
    paddingInline: layout.pageGutter,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  side: { marginBlockStart: 30 },
  act: { flexGrow: 1, height: 46 },
})

/** whether something has gone out of sight over the page */
const useGoneUp = () => {
  const own = useRef<HTMLHeadingElement>(null)
  const [gone, setGone] = useState(false)
  useEffect(() => {
    const element = own.current
    if (element === null) return
    const watch = new IntersectionObserver(([seen]) => {
      if (seen !== undefined)
        setGone(!seen.isIntersecting && seen.boundingClientRect.top < (seen.rootBounds?.top ?? 0))
    })
    watch.observe(element)
    return () => watch.disconnect()
  }, [])
  return [own, gone] as const
}

export function QuestionHand({
  work,
  go,
  ask,
  edits,
  item,
  options,
  preview,
  onBack,
}: {
  work: PaperWork
  go: PaperGo
  ask: Ask
  edits: PaperEdits
  item: ItemDto
  options: ItemOptions
  preview: PreviewDesk
  onBack: (event: React.MouseEvent<HTMLElement>) => void
}) {
  const { main, side } = useQuestionParts({ work, go, ask, item, options })
  const { batchId } = work
  const lead = useLead('items')
  const [title, gone] = useGoneUp()
  const navigate = useNavigate()
  const claims = usePageHref('assessment/batch-claims', {
    params: { batchId },
    search: { item: item.id, ...lead },
  })
  const figures = usePageHref('assessment/batch-statistics', {
    params: { batchId },
    search: { tab: 'items', item: item.id },
  })
  const name = nameOf(item.title)
  const group = work.tree.groupOf(item.scoreGroupId)
  const used = item.status !== 'draft'
  const fixed = work.closed || item.status === 'voided'
  return (
    <FolioSheet
      label={name}
      level={
        <FolioLevel
          back={(key) => (
            <BackToContents
              page="assessment/batch-items"
              batchId={batchId}
              label={m.items_back()}
              onPress={onBack}
              {...key}
            />
          )}
          // its name stands right under this line, until that has gone up
          name={
            gone
              ? name
              : group === undefined || group.parentGroupId === null
                ? m.items_tab()
                : groupNameOf(group.name)
          }
          keys={
            <QuestionMenu
              {...{ work, ask, edits, item }}
              before={[
                used &&
                  !isAutomatic(item) &&
                  claims !== undefined && {
                    name: m.records_tab(),
                    icon: TableIcon,
                    onAct: () => void navigate(claims),
                  },
                used &&
                  figures !== undefined && {
                    name: m.statistics_title(),
                    icon: ChartLineIcon,
                    onAct: () => void navigate(figures),
                  },
              ]}
            />
          }
        />
      }
    >
      <header {...stylex.props(styles.head)}>
        <h1 ref={title} {...stylex.props(styles.title)}>
          {name}
        </h1>
        {item.status !== 'active' && (
          <span {...stylex.props(styles.tag)}>
            <StandingTag question={{ item }} />
          </span>
        )}
        <div {...stylex.props(styles.facts)}>
          <QuestionFacts work={work} item={item} />
        </div>
      </header>
      <StoppedLine work={work} item={item} xstyle={styles.stopped} />
      <div data-testid="question-body" {...stylex.props(styles.body)}>
        {main}
        <div {...stylex.props(styles.side)}>{side}</div>
      </div>
      <FolioFoot>
        <Button
          variant="outline"
          data-testid="preview-open"
          onClick={() => preview.setOpen(true)}
          className={stylex.props(styles.act).className}
        >
          <EyeIcon aria-hidden />
          {m.preview_open()}
        </Button>
        <Button
          data-testid="question-setup"
          onClick={() => go.toSetup(item.id)}
          className={stylex.props(styles.act).className}
        >
          {fixed ? m.paper_seeSetup() : m.paper_setup()}
        </Button>
      </FolioFoot>
    </FolioSheet>
  )
}
