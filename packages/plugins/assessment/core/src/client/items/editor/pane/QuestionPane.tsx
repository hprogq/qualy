import { useEffect, useRef, type KeyboardEvent } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PanelRightCloseIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@qualy/ui/tabs'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import type { Placement } from '../../paper.ts'
import type { Naming } from '../compare.ts'
import { bar } from '../form.stylex.ts'
import type { EditorProblem } from '../model.ts'
import type { Question } from '../use-question.ts'
import { TryOut } from './TryOut.tsx'
import { Versions } from './Versions.tsx'
import type { TrialDesk } from './use-trial.ts'
import * as m from '#messages'

// What stands beside a question while it is composed: the question tried
// out, and what it was before.
//
// Beside the form where there is room for both, so a change and what it
// does to the score are seen together. Where there is not, it comes at a
// press: into the room the list of questions gives up, or laid over the form
// with the bar above still in reach, and on a phone over the whole of it.

export type PaneTab = 'try' | 'versions'

const styles = stylex.create({
  pane: {
    display: 'flex',
    width: { default: 400, [bar.snug]: 360 },
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.border,
    backgroundColor: tokens.surfaceInset,
    outline: 'none',
  },
  // no room beside the form: gone, unless it was asked for
  hidden: { display: { default: 'flex', [bar.single]: 'none' } },
  asked: {
    position: { default: 'static', [bar.laid]: 'absolute' },
    zIndex: { default: 'auto', [bar.laid]: 2 },
    insetBlock: { default: 'auto', [bar.laid]: 0 },
    insetInlineEnd: { default: 'auto', [bar.laid]: 0 },
    width: {
      default: 400,
      [bar.snug]: 360,
      [bar.laid]: 'min(400px, 100%)',
      [bar.narrow]: '100%',
    },
    borderInlineStartWidth: { default: 1, [bar.narrow]: 0 },
    boxShadow: {
      default: 'none',
      [bar.laid]: '0 8px 32px rgb(0 0 0 / 0.16)',
      [bar.narrow]: 'none',
    },
  },
  tabs: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  head: {
    display: 'flex',
    height: 40,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingInlineStart: 8,
    paddingInlineEnd: 6,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
    backgroundColor: tokens.background,
  },
  tab: { height: 39, fontSize: 13 },
  body: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
})

export function QuestionPane({
  question,
  trial,
  placement,
  naming,
  materialRange,
  tab,
  asked,
  readOnly,
  onTab,
  onGo,
  onHide,
}: {
  question: Question
  trial: TrialDesk
  placement: Placement
  naming: Naming
  materialRange: { start: string; end: string }
  tab: PaneTab
  /** there on somebody's asking, where something has to make way for it */
  asked: boolean
  readOnly: boolean
  onTab: (tab: PaneTab) => void
  onGo: (problem: EditorProblem) => void
  onHide: () => void
}) {
  const pane = useRef<HTMLElement>(null)
  // asked for, it takes the keyboard with it, and gives it back
  useEffect(() => {
    if (!asked) return
    const before = document.activeElement
    pane.current?.focus({ preventScroll: true })
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true })
    }
  }, [asked])
  const onKeyDown = (event: KeyboardEvent) => {
    // a menu or a calendar open inside it has already answered this one
    if (event.key !== 'Escape' || event.defaultPrevented || !asked) return
    event.stopPropagation()
    onHide()
  }
  return (
    <aside
      ref={pane}
      tabIndex={-1}
      aria-label={m.items_paneName()}
      {...stylex.props(styles.pane, asked ? styles.asked : styles.hidden)}
      onKeyDown={onKeyDown}
      data-testid="question-pane"
      data-tab={tab}
      data-asked={asked}
    >
      <Tabs value={tab} onValueChange={(next) => onTab(next as PaneTab)} xstyle={styles.tabs}>
        <div {...stylex.props(styles.head)}>
          <TabsList aria-label={m.items_paneName()}>
            <TabsTrigger value="try" xstyle={styles.tab}>
              {m.items_try()}
            </TabsTrigger>
            <TabsTrigger value="versions" xstyle={styles.tab}>
              {m.items_versions()}
            </TabsTrigger>
          </TabsList>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={m.items_paneHide()}
            title={m.items_paneHide()}
            onClick={onHide}
          >
            <PanelRightCloseIcon aria-hidden />
          </Button>
        </div>
        <TabsContent value="try" xstyle={tab === 'try' && styles.body}>
          {tab === 'try' && (
            <TryOut
              question={question}
              trial={trial}
              placement={placement}
              materialRange={materialRange}
              onGo={onGo}
            />
          )}
        </TabsContent>
        <TabsContent value="versions" xstyle={tab === 'versions' && styles.body}>
          {tab === 'versions' && (
            <Versions question={question} naming={naming} readOnly={readOnly} />
          )}
        </TabsContent>
      </Tabs>
    </aside>
  )
}
