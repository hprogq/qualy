import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  ChevronRightIcon,
  FilePlusIcon,
  FolderPlusIcon,
  HistoryIcon,
  PencilIcon,
  Trash2Icon,
} from 'lucide-react'
import { useList } from '@qualy/web-i18n'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { FolioFoot, FolioHead, FolioKey, FolioLevel, FolioSheet, FolioTabs } from '@qualy/ui/folio'
import { MoreMenu } from '@qualy/ui/more-menu'
import { Nothing } from '@qualy/ui/nothing'
import { SearchField } from '@qualy/ui/screen'
import { Tabs } from '@qualy/ui/tabs'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Marked } from '@qualy/web-table/marked'
import { trimAmount } from '../../entry/model.ts'
import { BackToContents } from '../../contents/BackToContents.tsx'
import { newQuestion } from '../question-keys.ts'
import type { TreeGroup } from '../paper.ts'
import type { PaperTab } from '../place.ts'
import type { PaperGo } from '../use-place.ts'
import { kindsOf, tabsOf } from './tabs.ts'
import type { Ask } from './asks.ts'
import { DuePart } from './DuePart.tsx'
import { StandingTag } from './Marks.tsx'
import { NewMenu } from './NewMenu.tsx'
import { RecordList } from './RecordSheet.tsx'
import { type PaperQuestion, paperRows, sharedOf } from './tree.ts'
import { caveatsOf, publishSays, usePicks } from './use-picks.ts'
import type { PaperWork } from './use-paper.ts'
import type { Press } from './use-press.ts'
import { usePublishing } from './use-publishing.ts'
import { byWords, eachWords, groupNameOf, methodOf, nameOf, newsWords } from './words.ts'
import * as m from '#messages'

// The questions of the round in the hand: the groups one under another, each
// with a card of what lies in it, and a question a page of its own. What is
// dragged at a desk is moved from a menu here.

const styles = stylex.create({
  worth: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 44,
    alignItems: 'baseline',
    gap: 6,
    paddingBlock: 9,
    fontSize: 15,
    lineHeight: '24px',
    textAlign: 'start',
    color: tokens.surfaceMutedForeground,
  },
  total: { fontSize: 18, fontWeight: 600, color: tokens.foreground },
  left: { marginInlineStart: 'auto', fontSize: 14 },
  due: { color: tokens.warningForeground },
  tools: { paddingBlock: '4px 2px', paddingInline: layout.pageGutter },
  tabs: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 3,
    display: 'flex',
    minHeight: 50,
    flexShrink: 0,
    alignItems: 'center',
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    overflowX: 'auto',
    scrollbarWidth: 'none',
    backgroundColor: tokens.background,
  },
  room: { paddingBlockEnd: 28 },
  group: { paddingInline: layout.pageGutter, paddingBlockStart: 18 },
  heading: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    gap: 8,
    marginInlineEnd: -10,
    paddingInlineStart: 4,
  },
  groupName: {
    minWidth: 0,
    margin: 0,
    fontSize: 16,
    lineHeight: '23px',
    fontWeight: 600,
    overflowWrap: 'anywhere',
  },
  cap: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: 14,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  card: {
    overflow: 'hidden',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 14,
    backgroundColor: tokens.surface,
  },
  inner: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    gap: 8,
    paddingInlineStart: 16,
    borderBlockStartWidth: { default: 1, ':first-child': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: 13.5,
    lineHeight: '19px',
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceInset,
  },
  innerName: { minWidth: 0, fontWeight: 500, overflowWrap: 'anywhere' },
  empty: {
    margin: 0,
    paddingBlock: 14,
    paddingInline: 16,
    fontSize: 14,
    color: tokens.mutedForeground,
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    borderBlockStartWidth: { default: 1, ':first-child': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  box: { display: 'grid', width: 44, height: 44, placeItems: 'center', marginInlineEnd: -26 },
  opens: {
    display: 'flex',
    minWidth: 0,
    minHeight: 62,
    flexGrow: 1,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 10,
    paddingInlineStart: 16,
    paddingInlineEnd: 12,
    textAlign: 'start',
    outline: 'none',
    backgroundColor: { default: 'transparent', ':active': tokens.surfaceInset },
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  words: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 1 },
  names: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 8 },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 16,
    lineHeight: '24px',
    fontWeight: 500,
  },
  stopped: { color: tokens.mutedForeground },
  says: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  wraps: { whiteSpace: 'normal' },
  fact: { marginInlineEnd: { default: 12, ':last-child': 0 } },
  glyph: { width: 17, height: 17, flexShrink: 0, color: tokens.mutedForeground },
  record: { paddingInline: layout.pageGutter, paddingBlockEnd: 28 },
  footSays: { minWidth: 0, flexGrow: 1, flexBasis: '0%', fontSize: 13, lineHeight: '19px' },
  loose: { marginBlockStart: 14 },
})

/** the outermost group as a line to press: what the round is worth, and what is left of it */
function WorthLine({ work, ask }: { work: PaperWork; ask: Ask }) {
  const { root } = work.tree
  const shared = sharedOf(work.tree)
  if (root === undefined) return null
  const left = shared?.left === null || shared === null ? 0 : Number(shared.left)
  return (
    <button
      type="button"
      disabled={work.closed}
      onClick={() => ask({ kind: 'paper', group: root })}
      {...stylex.props(styles.worth)}
    >
      {m.items_paperTotal()}
      <span {...stylex.props(styles.total)}>
        {root.cap === null
          ? m.items_structureUncapped()
          : m.paper_points({ amount: trimAmount(root.cap) })}
      </span>
      {shared !== null && (
        <span {...stylex.props(styles.left, (shared.open > 0 || left !== 0) && styles.due)}>
          {shared.open > 0
            ? m.paper_sharedOpen({ count: shared.open })
            : left > 0
              ? m.paper_handLeft({ left: shared.left ?? '' })
              : left < 0
                ? m.paper_handOver({ over: (shared.left ?? '').replace('-', '') })
                : m.paper_handShared()}
        </span>
      )}
    </button>
  )
}

function QuestionRow({
  work,
  question,
  find = '',
  tagged = true,
  notes,
  lead,
  onOpen,
}: {
  work: PaperWork
  question: PaperQuestion
  find?: string
  tagged?: boolean
  /** what is said under its name, where the list is about that */
  notes?: { readonly says?: string; readonly due: readonly string[] }
  lead?: ReactNode
  onOpen: () => void
}) {
  const listed = useList()
  const { item } = question
  const stopped = item?.status === 'voided'
  const due = notes?.due ?? [
    ...(stopped ? [] : newsWords(work.standing.get(question.id)?.news ?? [], listed)),
    ...(question.unsaved ? [item === null ? m.items_versionNew() : m.items_unsaved()] : []),
  ]
  const each = item === null || methodOf(item) === 'other' ? null : eachWords(item)
  const says =
    notes !== undefined
      ? [notes.says ?? '']
      : item === null
        ? []
        : [byWords(item), ...(each === null ? [] : [each])]
  return (
    <div {...stylex.props(styles.row)}>
      {lead}
      <button
        type="button"
        data-line={question.key}
        onClick={onOpen}
        {...stylex.props(styles.opens)}
      >
        <span {...stylex.props(styles.words)}>
          <span {...stylex.props(styles.names)}>
            <span {...stylex.props(styles.name, stopped && styles.stopped)}>
              <Marked text={nameOf(question.title)} sought={find} />
            </span>
            {tagged && <StandingTag question={question} />}
          </span>
          {says.some((one) => one !== '') && (
            <span {...stylex.props(styles.says, notes !== undefined && styles.wraps)}>
              {says.map((one) => (
                <span key={one} {...stylex.props(styles.fact)}>
                  {one}
                </span>
              ))}
            </span>
          )}
          {due.length > 0 && (
            <span {...stylex.props(styles.says, styles.wraps, styles.due)}>{listed(due)}</span>
          )}
        </span>
        <ChevronRightIcon aria-hidden {...stylex.props(styles.glyph)} />
      </button>
    </div>
  )
}

function GroupMenu({
  work,
  go,
  ask,
  group,
}: {
  work: PaperWork
  go: PaperGo
  ask: Ask
  group: TreeGroup
}) {
  if (work.closed) return null
  const empty = work.tree.ownOf(group.id).length + work.tree.kidsOf(group.id).length === 0
  return (
    <MoreMenu
      label={m.paper_groupMenu({ name: groupNameOf(group.name) })}
      groups={[
        [
          {
            name: m.paper_editGroup(),
            icon: PencilIcon,
            onAct: () => ask({ kind: 'group', group }),
          },
          {
            name: m.paper_newQuestion(),
            icon: FilePlusIcon,
            onAct: () => go.toSetup(newQuestion(), 'home', { into: group.id }),
          },
          {
            name: m.paper_newInner(),
            icon: FolderPlusIcon,
            onAct: () => ask({ kind: 'new-group', parentId: group.id }),
          },
          empty && {
            name: m.paper_dropGroup(),
            icon: Trash2Icon,
            danger: true,
            onAct: () => ask({ kind: 'drop-group', group }),
          },
        ],
      ]}
    />
  )
}

export function PaperHand({
  work,
  go,
  ask,
  tab: asked,
  find,
  onFind,
  onOpen,
}: {
  work: PaperWork
  go: PaperGo
  ask: Ask
  tab: PaperTab
  find: string
  onFind: (words: string) => void
  /** goes to the page of a question, which is a step to come back from */
  onOpen: (question: PaperQuestion) => void
}) {
  const { tree } = work
  const { root } = tree
  const kinds = kindsOf(work)
  const tabs = tabsOf(work, kinds)
  const tab = tabs.some(({ value }) => value === asked) ? asked : 'all'
  const picks = usePicks(kinds.unused)
  const { publish, running, at, of, refused } = usePublishing(work.refresh)
  const words = find.trim()
  const rows = root === undefined ? [] : paperRows(tree, root.id, { find })
  const cap = (group: TreeGroup) => (
    <span {...stylex.props(styles.cap)}>
      {group.cap === null
        ? m.items_structureUncapped()
        : m.items_capChip({ value: trimAmount(group.cap) })}
    </span>
  )
  /** a card to each group of the first level, with the groups inside it as parts of that */
  const cards: { group: TreeGroup | null; lines: ReactNode[] }[] = []
  for (const row of rows) {
    if (row.kind === 'group' && row.depth === 0) {
      cards.push({ group: row.group, lines: [] })
      continue
    }
    if (cards.length === 0) cards.push({ group: null, lines: [] })
    const { lines } = cards.at(-1)!
    lines.push(
      row.kind === 'group' ? (
        <div key={row.group.id} {...stylex.props(styles.inner)}>
          <span {...stylex.props(styles.innerName)}>
            <Marked text={groupNameOf(row.group.name)} sought={find} />
          </span>
          {cap(row.group)}
          <GroupMenu {...{ work, go, ask }} group={row.group} />
        </div>
      ) : (
        <QuestionRow
          key={row.question.key}
          work={work}
          question={row.question}
          find={find}
          onOpen={() => onOpen(row.question)}
        />
      ),
    )
  }
  return (
    <FolioSheet label={m.items_tab()}>
      <FolioHead
        page={m.items_tab()}
        title={m.items_tab()}
        keys={
          <>
            <FolioKey icon={HistoryIcon} label={m.paper_record()} onClick={() => go.toRecord()} />
            <NewMenu {...{ work, go, ask }} />
          </>
        }
      >
        <WorthLine work={work} ask={ask} />
      </FolioHead>
      <div {...stylex.props(styles.tools)}>
        <SearchField
          name="paper-search"
          value={find}
          onChange={(next) => {
            onFind(next)
            if (next !== '' && tab !== 'all') go.toAll('all', 'replace')
          }}
          label={m.items_structureSearch()}
        />
      </div>
      <Tabs value={tab} onValueChange={(next) => go.toAll(next as PaperTab, 'replace')}>
        <div {...stylex.props(styles.tabs)}>
          <FolioTabs label={m.items_tab()} chosen={tab} tabs={tabs} />
        </div>
      </Tabs>
      <div data-testid="paper-hand" {...stylex.props(styles.room)}>
        {tab === 'due' ? (
          <DuePart work={work} ask={ask} />
        ) : tab === 'unused' || tab === 'stopped' ? (
          <div {...stylex.props(styles.group, styles.loose)}>
            <div {...stylex.props(styles.card)}>
              {kinds[tab].map((question) => (
                <QuestionRow
                  key={question.key}
                  work={work}
                  question={question}
                  tagged={false}
                  notes={
                    tab === 'stopped'
                      ? { says: question.item?.voidReason ?? '', due: [] }
                      : { due: caveatsOf(work, question, refused) }
                  }
                  lead={
                    tab === 'unused' && !work.closed ? (
                      <span {...stylex.props(styles.box)}>
                        <Checkbox
                          aria-label={m.paper_pick({ name: nameOf(question.title) })}
                          checked={picks.isPicked(question)}
                          disabled={running}
                          onCheckedChange={(on) => picks.pick(question, on)}
                        />
                      </span>
                    ) : undefined
                  }
                  onOpen={() => onOpen(question)}
                />
              ))}
            </div>
          </div>
        ) : rows.length === 0 ? (
          words === '' ? (
            <Nothing title={m.paper_noneTitle()} says={m.paper_noneSays()} />
          ) : (
            <Nothing small state="narrowed" title={m.paper_noMatch()} />
          )
        ) : (
          cards.map(({ group, lines }) => (
            <section
              key={group?.id ?? 'loose'}
              data-enters=""
              aria-label={group === null ? m.items_groupWhole() : groupNameOf(group.name)}
              {...stylex.props(styles.group, group === null && styles.loose)}
            >
              {group !== null && (
                <div {...stylex.props(styles.heading)}>
                  <h2 {...stylex.props(styles.groupName)}>
                    <Marked text={groupNameOf(group.name)} sought={find} />
                  </h2>
                  {cap(group)}
                  <GroupMenu {...{ work, go, ask }} group={group} />
                </div>
              )}
              <div {...stylex.props(styles.card)}>
                {lines.length === 0 ? (
                  <p {...stylex.props(styles.empty)}>{m.paper_groupNoneTitle()}</p>
                ) : (
                  lines
                )}
              </div>
            </section>
          ))
        )}
      </div>
      {tab === 'unused' && !work.closed && (
        <FolioFoot>
          <span {...stylex.props(styles.footSays)}>{publishSays(work)}</span>
          <Button
            disabled={running || picks.picked.length === 0}
            onClick={() => publish(picks.picked.map(({ id }) => id))}
          >
            {running
              ? m.items_publishingCount({ at, total: of })
              : m.items_publishCount({ count: picks.picked.length })}
          </Button>
        </FolioFoot>
      )}
    </FolioSheet>
  )
}

/** the record of changes as a page over the list */
export function RecordHand({
  work,
  press,
  onBack,
}: {
  work: PaperWork
  press: Press
  onBack: (event: React.MouseEvent<HTMLElement>) => void
}) {
  return (
    <FolioSheet
      label={m.paper_record()}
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
          name={m.paper_record()}
        />
      }
    >
      <div {...stylex.props(styles.record)}>
        <RecordList work={work} kind="all" find="" press={press} />
      </div>
    </FolioSheet>
  )
}
