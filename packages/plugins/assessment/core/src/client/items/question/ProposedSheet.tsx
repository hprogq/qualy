import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { FolioHead, FolioSheet } from '@qualy/ui/folio'
import { Spinner } from '@qualy/ui/spinner'
import type { ProposedQuestion } from '../../../surfaces.ts'
import type { ItemOptions } from '../options.ts'
import type { Ask } from '../paper/asks.ts'
import type { PaperWork } from '../paper/use-paper.ts'
import { nameOf } from '../paper/words.ts'
import type { SetupPanel } from '../place.ts'
import { GroundsPart } from './GroundsPart.tsx'
import { itemProposed } from './proposed.ts'
import { ProposedTag } from './ProposedTag.tsx'
import { QuestionFacts } from './QuestionSheet.tsx'
import { SheetName, SheetSplit } from './SheetSplit.tsx'
import { useProposedParts } from './use-proposed-parts.tsx'
import * as m from '#messages'

// A question somebody proposes, read on the page it would have: what it was
// made from stands beside it, and it is taken in, changed first, or left out.

const styles = stylex.create({
  apart: { marginInlineEnd: 2 },
})

export function ProposedSheet({
  work,
  ask,
  proposed,
  options,
  onSetup,
}: {
  work: PaperWork
  ask: Ask
  proposed: ProposedQuestion
  options: ItemOptions
  /** opens it where it is set up, on one of the pages there */
  onSetup: (panel?: SetupPanel) => void
}) {
  const { busy, grounds, onTake, onLeave } = proposed
  const { main, way } = useProposedParts({
    work,
    ask,
    proposed,
    options,
    onEdit: busy ? undefined : onSetup,
  })
  const item = itemProposed(work.batchId, proposed)
  const name = nameOf(item.title)
  return (
    <FolioSheet label={name}>
      <FolioHead
        page={m.items_tab()}
        title={<SheetName>{name}</SheetName>}
        note={<ProposedTag>{proposed.tag}</ProposedTag>}
        contentsLabel={m.paper_contents()}
        ruled
        keys={
          <>
            <Button
              variant="ghost"
              disabled={busy}
              data-testid="proposed-leave"
              onClick={onLeave}
              className={stylex.props(styles.apart).className}
            >
              {m.question_leave()}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              data-testid="proposed-setup"
              onClick={() => onSetup()}
            >
              {m.question_change()}
            </Button>
            <Button disabled={busy} aria-busy={busy} data-testid="proposed-take" onClick={onTake}>
              {busy && <Spinner />}
              {m.question_take()}
            </Button>
          </>
        }
      >
        <QuestionFacts work={work} item={item} />
      </FolioHead>
      <SheetSplit
        side={
          <>
            {way}
            <GroundsPart grounds={grounds} />
          </>
        }
      >
        {main}
      </SheetSplit>
    </FolioSheet>
  )
}
