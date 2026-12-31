import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PanelRightCloseIcon } from 'lucide-react'
import { FolioRise, FolioTabs } from '@qualy/ui/folio'
import { IconKey } from '@qualy/ui/icon-key'
import { ScrollArea } from '@qualy/ui/scroll-area'
import { SideSheet } from '@qualy/ui/sheets'
import { Tabs } from '@qualy/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useEnters } from '@qualy/ui/use-enters'
import type { Placement } from '../paper.ts'
import type { EditorProblem } from '../editor/draft/problem.ts'
import type { Previewed } from './previewed.ts'
import { ReadingPart } from './ReadingPart.tsx'
import { RoutePart } from './RoutePart.tsx'
import { TryFoot, TryPart } from './TryPart.tsx'
import type { PreviewDesk, PreviewTab } from './use-preview.ts'
import { useTrial } from './use-trial.ts'
import * as m from '#messages'

// A question as those it is made for meet it: filled in and scored, who would
// review it for one of them, and what may be read about how it is judged -
// apart from one another, as they are at the bench.
//
// It keeps nothing of the question, so whatever is tried in it changes
// nothing.

const styles = stylex.create({
  head: {
    display: 'flex',
    minHeight: 66,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingInline: '22px 16px',
  },
  glyph: { width: 16, height: 16 },
  room: { minHeight: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  // the line under the chosen one lies on the line under all of them
  strip: { marginBlock: '-10px -13px' },
  body: { boxSizing: 'border-box', paddingBlock: '6px 30px', paddingInline: 22 },
})

export interface PreviewGiven {
  readonly question: Previewed
  /** the name what is filled in of it is kept under */
  readonly under: string
  /** the round's own dates, which bound what a date field may be asked */
  readonly materialRange: { readonly start: string; readonly end: string }
  /** the groups the points pass through, nearest first */
  readonly placement: Placement
  /** takes the reader to what keeps the question from having a score */
  readonly onGo?: ((problem: EditorProblem) => void) | undefined
}

/** which parts there are: a question nobody reviews has no way to show */
const tabsOf = ({ draft }: Previewed): readonly { value: PreviewTab; name: string }[] => [
  { value: 'try', name: m.preview_try() },
  ...(draft.mode === 'review' ? [{ value: 'route' as const, name: m.preview_route() }] : []),
  { value: 'reading', name: m.preview_reading() },
]

const useParts = (
  { question, under, materialRange, placement, onGo }: PreviewGiven,
  desk: PreviewDesk,
  /** what its foot stands in has margins and an edge of its own */
  held: boolean,
): { readonly tab: PreviewTab; readonly body: ReactNode; readonly foot: ReactNode } => {
  const tab = tabsOf(question).some(({ value }) => value === desk.tab) ? desk.tab : 'try'
  // what was filled in is still there when the reader comes back to it
  const trial = useTrial(question, tab === 'try', { kept: desk.tries, under })
  switch (tab) {
    case 'try':
      return {
        tab,
        body: <TryPart {...{ question, trial, materialRange }} />,
        foot: <TryFoot {...{ question, trial, placement, onGo, held }} />,
      }
    case 'route':
      return { tab, body: <RoutePart question={question} desk={desk} />, foot: null }
    case 'reading':
      return { tab, body: <ReadingPart question={question} />, foot: null }
  }
}

/** beside the page where there is room for it, and over it where there is not */
export function PreviewSheet({ given, desk }: { given: PreviewGiven; desk: PreviewDesk }) {
  const { tab, body, foot } = useParts(given, desk, false)
  // Opened by the page it stands beside, it comes as it does for whoever opens
  // it; from then on it is there, whichever of them is gone to.
  const enters = useEnters()
  const [brought, setBrought] = useState(enters && desk.open === undefined)
  return (
    <SideSheet
      label={m.preview_title()}
      testId="preview"
      // it is there by itself as long as nobody has put it anywhere
      roomy={desk.open === undefined}
      comes={desk.comes || brought}
      onCame={() => {
        setBrought(false)
        desk.came()
      }}
      onEscape={() => desk.setOpen(false)}
    >
      <header {...stylex.props(styles.head)}>
        <ToggleGroup
          aria-label={m.preview_tabs()}
          shape="field"
          value={tab}
          onValueChange={(next) => next !== '' && desk.setTab(next as PreviewTab)}
        >
          {tabsOf(given.question).map(({ value, name }) => (
            <ToggleGroupItem key={value} value={value}>
              {name}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <IconKey
          label={m.preview_shut()}
          title={m.preview_shut()}
          data-testid="preview-shut"
          onClick={() => desk.setOpen(false)}
        >
          <PanelRightCloseIcon aria-hidden {...stylex.props(styles.glyph)} />
        </IconKey>
      </header>
      <ScrollArea scrollbars="y" xstyle={styles.room}>
        <div {...stylex.props(styles.body)}>{body}</div>
      </ScrollArea>
      {foot}
    </SideSheet>
  )
}

/** the same from below, for the hand */
export function PreviewRise({
  given,
  desk,
  open,
}: {
  given: PreviewGiven
  desk: PreviewDesk
  /** false while it goes away */
  open: boolean
}) {
  const { tab, body, foot } = useParts(given, desk, true)
  return (
    <FolioRise
      open={open}
      title={m.preview_title()}
      onClose={() => desk.setOpen(false)}
      tools={
        <div {...stylex.props(styles.strip)}>
          <Tabs value={tab} onValueChange={(next) => desk.setTab(next as PreviewTab)}>
            <FolioTabs label={m.preview_tabs()} chosen={tab} tabs={tabsOf(given.question)} />
          </Tabs>
        </div>
      }
      foot={foot ?? undefined}
    >
      {body}
    </FolioRise>
  )
}
