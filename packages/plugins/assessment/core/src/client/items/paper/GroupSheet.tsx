import * as stylex from '@stylexjs/stylex'
import { ChartLineIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioHead, FolioSheet } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { PageLink, usePageAvailable } from '@qualy/web-runtime'
import { trimAmount } from '../../entry/model.ts'
import type { TreeGroup } from '../paper.ts'
import type { PaperGo } from '../use-place.ts'
import type { Ask } from './asks.ts'
import { Fact, Facts } from './Facts.tsx'
import { NewMenu } from './NewMenu.tsx'
import { PaperTable } from './PaperTable.tsx'
import type { Carry } from './use-carry.ts'
import type { Folds } from './use-folds.ts'
import type { PaperWork } from './use-paper.ts'
import type { Press } from './use-press.ts'
import { groupNameOf } from './words.ts'
import { pathOf } from './path-of.ts'
import * as m from '#messages'

// One group of the paper: how much it counts at most and at least, what that
// adds up into, and everything that lies in it.

const styles = stylex.create({
  glyph: { width: 15, height: 15 },
  link: { gap: 6, paddingInline: 10 },
})

/** where points go next: into which group and how much that counts at most, or straight into the total */
export function CountsIn({ work, groupId }: { work: PaperWork; groupId: string | null }) {
  const path = pathOf(work.tree, groupId)
  const last = path.at(-1)
  if (last === undefined) return <Fact>{m.items_groupWhole()}</Fact>
  const limit = ({ name, cap }: TreeGroup) =>
    cap === null
      ? m.items_ceilingSectionFree({ name: groupNameOf(name) })
      : m.items_ceilingSectionCapped({ name: groupNameOf(name), value: trimAmount(cap) })
  return (
    <Fact title={path.map(limit).join(' / ')}>
      {last.cap === null
        ? m.paper_countsIn({ name: groupNameOf(last.name) })
        : m.paper_countsInMost({ name: groupNameOf(last.name), cap: trimAmount(last.cap) })}
    </Fact>
  )
}

/** the way to a neighbour page of the round, among the keys of a head */
export function HeadLink({
  page,
  batchId,
  search,
  icon: Glyph,
  children,
}: {
  page: 'assessment/batch-statistics' | 'assessment/batch-claims'
  batchId: string
  search: Record<string, string>
  icon: typeof ChartLineIcon
  children: React.ReactNode
}) {
  if (!usePageAvailable(page)) return null
  return (
    <Button variant="ghost" asChild className={stylex.props(styles.link).className}>
      <PageLink page={page} params={{ batchId }} search={search}>
        <Glyph aria-hidden {...stylex.props(styles.glyph)} />
        {children}
      </PageLink>
    </Button>
  )
}

export function GroupFacts({ work, group }: { work: PaperWork; group: TreeGroup }) {
  const points = (amount: string | null, none: string) =>
    amount === null ? none : m.paper_points({ amount: trimAmount(amount) })
  const count = work.tree.inside(group.id).length
  return (
    <Facts>
      <Fact name={m.items_groupCap()}>{points(group.cap, m.items_structureUncapped())}</Fact>
      <Fact name={m.items_groupFloor()}>{points(group.floor, m.items_paperFloorNone())}</Fact>
      <CountsIn work={work} groupId={group.parentGroupId} />
      <Fact>{m.paper_many({ count })}</Fact>
    </Facts>
  )
}

export function GroupSheet({
  work,
  go,
  ask,
  group,
  folds,
  carry,
  press,
}: {
  work: PaperWork
  go: PaperGo
  ask: Ask
  group: TreeGroup
  folds: Folds
  carry: Carry | undefined
  press: Press
}) {
  const name = groupNameOf(group.name)
  return (
    <FolioSheet label={name}>
      <FolioHead
        page={m.items_tab()}
        title={<span title={group.name}>{name}</span>}
        contentsLabel={m.paper_contents()}
        ruled
        keys={
          <>
            <HeadLink
              page="assessment/batch-statistics"
              batchId={work.batchId}
              search={{ tab: 'items', group: work.tree.topOf(group.id)?.id ?? '' }}
              icon={ChartLineIcon}
            >
              {m.statistics_title()}
            </HeadLink>
            {!work.closed && (
              <Button variant="outline" onClick={() => ask({ kind: 'group', group })}>
                {m.paper_editGroup()}
              </Button>
            )}
            <NewMenu {...{ work, go, ask }} into={group.id} />
          </>
        }
      >
        <GroupFacts work={work} group={group} />
      </FolioHead>
      <FolioBody data-testid="group-body">
        <PaperTable
          work={work}
          from={group.id}
          empty={
            <Nothing
              title={m.paper_groupNoneTitle()}
              {...(work.closed ? {} : { says: m.paper_groupNoneSays() })}
            >
              <NewMenu {...{ work, go, ask }} into={group.id} />
            </Nothing>
          }
          {...{ folds, carry, press }}
        />
      </FolioBody>
    </FolioSheet>
  )
}
