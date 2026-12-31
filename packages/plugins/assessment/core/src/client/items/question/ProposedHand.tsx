import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { FolioFoot, FolioLevel, FolioRise, FolioSheet } from '@qualy/ui/folio'
import { Spinner } from '@qualy/ui/spinner'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ProposedQuestion } from '../../../surfaces.ts'
import { BackToContents } from '../../contents/BackToContents.tsx'
import type { ItemOptions } from '../options.ts'
import type { Ask } from '../paper/asks.ts'
import type { PaperWork } from '../paper/use-paper.ts'
import { nameOf } from '../paper/words.ts'
import type { SetupPanel } from '../place.ts'
import { Grounds } from './GroundsPart.tsx'
import { itemProposed } from './proposed.ts'
import { ProposedTag } from './ProposedTag.tsx'
import { QuestionFacts } from './QuestionSheet.tsx'
import { questionSheet } from './shape.stylex.ts'
import { useProposedParts } from './use-proposed-parts.tsx'
import * as m from '#messages'

// The same in the hand: what it was made from comes up from below, and the
// three keys stand under the thumb.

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
  tag: { display: 'flex', alignItems: 'center', gap: 10, marginBlockStart: 8 },
  place: { fontSize: 14, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  facts: { marginBlockStart: 10 },
  grounds: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 52,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 0,
    paddingInline: layout.pageGutter,
    borderWidth: 0,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    fontFamily: 'inherit',
    fontSize: 16,
    lineHeight: '24px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: tokens.surfaceInset,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  groundsName: { flexShrink: 0, fontWeight: 600 },
  groundsSays: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    fontSize: 15,
    textAlign: 'end',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  goes: { width: 18, height: 18, flexShrink: 0, color: tokens.mutedForeground },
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
  act: { flexGrow: 1, flexBasis: 0, height: 46, paddingInline: 8, fontSize: 16 },
})

export function ProposedHand({
  work,
  ask,
  proposed,
  options,
  onSetup,
  onBack,
}: {
  work: PaperWork
  ask: Ask
  proposed: ProposedQuestion
  options: ItemOptions
  onSetup: (panel?: SetupPanel) => void
  onBack: (event: React.MouseEvent<HTMLElement>) => void
}) {
  const { busy, grounds, at, of, onTake, onLeave } = proposed
  const { main, way } = useProposedParts({
    work,
    ask,
    proposed,
    options,
    onEdit: busy ? undefined : onSetup,
  })
  const [reading, setReading] = useState(false)
  const item = itemProposed(work.batchId, proposed)
  const name = nameOf(item.title)
  const [first = '', ...more] = [
    ...new Set(grounds.map((one) => one.name ?? m.question_groundsOwn())),
  ]
  return (
    <FolioSheet
      label={name}
      level={
        <FolioLevel
          back={(key) => (
            <BackToContents
              page="assessment/batch-items"
              batchId={work.batchId}
              label={m.items_back()}
              onPress={onBack}
              {...key}
            />
          )}
          name={m.items_tab()}
        />
      }
    >
      <header {...stylex.props(styles.head)}>
        <h1 {...stylex.props(styles.title)}>{name}</h1>
        <div {...stylex.props(styles.tag)}>
          <ProposedTag>{proposed.tag}</ProposedTag>
          {of > 1 && (
            <span {...stylex.props(styles.place)}>{m.question_proposedPlace({ at, of })}</span>
          )}
        </div>
        <div {...stylex.props(styles.facts)}>
          <QuestionFacts work={work} item={item} />
        </div>
      </header>
      {grounds.length > 0 && (
        <button
          type="button"
          aria-haspopup="dialog"
          data-testid="question-grounds"
          onClick={() => setReading(true)}
          {...stylex.props(styles.grounds)}
        >
          <span {...stylex.props(styles.groundsName)}>{m.question_grounds()}</span>
          <span {...stylex.props(styles.groundsSays)}>
            {more.length === 0 ? first : m.question_groundsMany({ first, count: more.length + 1 })}
          </span>
          <ChevronRightIcon aria-hidden {...stylex.props(styles.goes)} />
        </button>
      )}
      <div data-testid="question-body" {...stylex.props(styles.body)}>
        {main}
        <div {...stylex.props(styles.side)}>{way}</div>
      </div>
      <FolioFoot>
        <Button
          variant="outline"
          disabled={busy}
          data-testid="proposed-leave"
          onClick={onLeave}
          className={stylex.props(styles.act).className}
        >
          {m.question_leave()}
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          data-testid="proposed-setup"
          onClick={() => onSetup()}
          className={stylex.props(styles.act).className}
        >
          {m.question_change()}
        </Button>
        <Button
          disabled={busy}
          aria-busy={busy}
          data-testid="proposed-take"
          onClick={onTake}
          className={stylex.props(styles.act).className}
        >
          {busy && <Spinner />}
          {m.question_take()}
        </Button>
      </FolioFoot>
      <FolioRise open={reading} title={m.question_grounds()} onClose={() => setReading(false)}>
        <Grounds grounds={grounds} />
      </FolioRise>
    </FolioSheet>
  )
}
