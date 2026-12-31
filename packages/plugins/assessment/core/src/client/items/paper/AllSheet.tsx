import { Tabs } from '@qualy/ui/tabs'
import { FolioBody, FolioHead, FolioLine, FolioSheet, FolioTabs } from '@qualy/ui/folio'
import * as stylex from '@stylexjs/stylex'
import { PencilIcon } from 'lucide-react'
import { Hints } from '@qualy/ui/hints'
import { IconKey } from '@qualy/ui/icon-key'
import { Nothing } from '@qualy/ui/nothing'
import { SearchField } from '@qualy/ui/screen'
import { trimAmount } from '../../entry/model.ts'
import type { PaperTab } from '../place.ts'
import type { PaperGo } from '../use-place.ts'
import type { Ask } from './asks.ts'
import { DuePart } from './DuePart.tsx'
import { Fact, Facts } from './Facts.tsx'
import { NewMenu } from './NewMenu.tsx'
import { PaperTable } from './PaperTable.tsx'
import { StoppedPart } from './StoppedPart.tsx'
import { sharedOf } from './tree.ts'
import { UnusedPart } from './UnusedPart.tsx'
import type { Carry } from './use-carry.ts'
import type { Folds } from './use-folds.ts'
import type { PaperWork } from './use-paper.ts'
import type { Press } from './use-press.ts'
import { groupNameOf } from './words.ts'
import { kindsOf, tabsOf } from './tabs.ts'
import * as m from '#messages'

// Every question of the round: the whole paper as a table, those not in use
// yet and those out of use, and what waits for somebody to see to it. Over it
// what the round is worth, and how much of that the groups have been given.

const styles = stylex.create({
  tabs: { flexShrink: 0 },
  search: { width: 240 },
  glyph: { width: 15, height: 15 },
})

/** how much the round is worth and whether the groups have been given all of it */
export function Worth({ work, ask }: { work: PaperWork; ask: Ask }) {
  const { root } = work.tree
  const shared = sharedOf(work.tree)
  if (root === undefined) return null
  const points = (amount: string) => m.paper_points({ amount: trimAmount(amount) })
  const left = shared?.left ?? null
  return (
    <Hints>
      <Facts
        {...(work.closed
          ? {}
          : {
              end: (
                <IconKey
                  label={m.items_paperEdit()}
                  onClick={() => ask({ kind: 'paper', group: root })}
                >
                  <PencilIcon aria-hidden {...stylex.props(styles.glyph)} />
                </IconKey>
              ),
            })}
      >
        <Fact title={root.name}>{groupNameOf(root.name)}</Fact>
        <Fact name={m.items_paperTotal()}>
          {root.cap === null ? m.items_structureUncapped() : points(root.cap)}
        </Fact>
        {root.floor !== null && <Fact name={m.items_groupFloor()}>{points(root.floor)}</Fact>}
        {shared === null ? null : shared.open > 0 ? (
          <Fact due>{m.paper_sharedOpen({ count: shared.open })}</Fact>
        ) : left === null || Number(left) === 0 ? (
          <Fact>{m.paper_shared({ sum: shared.sum })}</Fact>
        ) : Number(left) > 0 ? (
          <Fact due>{m.paper_sharedLeft({ sum: shared.sum, left })}</Fact>
        ) : (
          <Fact due>{m.paper_sharedOver({ sum: shared.sum, over: left.replace('-', '') })}</Fact>
        )}
      </Facts>
    </Hints>
  )
}

export function AllSheet({
  work,
  go,
  ask,
  tab: asked,
  folds,
  carry,
  press,
  find,
  onFind,
}: {
  work: PaperWork
  go: PaperGo
  ask: Ask
  tab: PaperTab
  folds: Folds
  carry: Carry | undefined
  press: Press
  find: string
  onFind: (words: string) => void
}) {
  const { root } = work.tree
  const kinds = kindsOf(work)
  const tabs = tabsOf(work, kinds)
  // one whose last question has gone is not there any more
  const tab = tabs.some(({ value }) => value === asked) ? asked : 'all'
  return (
    <FolioSheet label={m.paper_all()}>
      <FolioHead
        page={m.items_tab()}
        title={m.paper_all()}
        contentsLabel={m.paper_contents()}
        tools={
          <SearchField
            name="paper-search"
            value={find}
            onChange={(words) => {
              onFind(words)
              // it looks through all of them
              if (words !== '' && tab !== 'all') go.toAll('all', 'replace')
            }}
            label={m.items_structureSearch()}
            xstyle={styles.search}
          />
        }
        keys={<NewMenu {...{ work, go, ask }} />}
      >
        <Worth work={work} ask={ask} />
      </FolioHead>
      <Tabs
        value={tab}
        onValueChange={(next) => go.toAll(next as PaperTab, 'replace')}
        xstyle={styles.tabs}
      >
        <FolioLine>
          <FolioTabs label={m.items_tab()} chosen={tab} tabs={tabs} />
        </FolioLine>
      </Tabs>
      {tab === 'unused' ? (
        <UnusedPart work={work} questions={kinds.unused} press={press} />
      ) : tab === 'stopped' ? (
        <StoppedPart work={work} questions={kinds.stopped} press={press} ask={ask} />
      ) : (
        <FolioBody key={tab} data-testid="paper-body">
          {tab === 'due' ? (
            <DuePart work={work} ask={ask} />
          ) : (
            <PaperTable
              work={work}
              from={root?.id ?? ''}
              empty={
                <Nothing title={m.paper_noneTitle()} says={m.paper_noneSays()}>
                  <NewMenu {...{ work, go, ask }} />
                </Nothing>
              }
              {...{ find, folds, carry, press }}
            />
          )}
        </FolioBody>
      )}
    </FolioSheet>
  )
}
