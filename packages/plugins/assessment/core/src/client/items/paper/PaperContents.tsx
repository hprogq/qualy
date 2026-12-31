import { Fragment } from 'react'
import { ContentsGap, ContentsHead, ContentsLine, ContentsList } from '@qualy/ui/folio'
import { useList } from '@qualy/web-i18n'
import { trimAmount } from '../../entry/model.ts'
import type { TreeGroup } from '../paper.ts'
import type { PaperPlace } from '../place.ts'
import type { PaperGo } from '../use-place.ts'
import { CarryLine } from './CarryLine.tsx'
import { DueDot, StandingTag } from './Marks.tsx'
import type { PaperQuestion } from './tree.ts'
import type { Carry } from './use-carry.ts'
import type { Folds } from './use-folds.ts'
import type { PaperWork } from './use-paper.ts'
import { groupNameOf, nameOf, newsWords } from './words.ts'
import * as m from '#messages'

// The paper of the round beside whatever is open of it: everything together,
// what was changed about it, and every group with the questions in it and how
// much it counts at most. A press opens a line; lines are carried to where
// they belong.

/** the line of whatever is open, by its place */
const openedLine = (place: PaperPlace): string =>
  place.view === 'group' ? place.groupId : place.view === 'question' ? place.itemId : place.view

export function PaperContents({
  work,
  go,
  place,
  folds,
  carry,
}: {
  work: PaperWork
  go: PaperGo
  place: PaperPlace
  folds: Folds
  /** none where nothing may be moved */
  carry: Carry | undefined
}) {
  const listed = useList()
  const { tree, standing } = work
  const opened = openedLine(place)
  const pick = (act: () => void) => () => {
    if (carry?.carried() !== true) act()
  }

  const question = (one: PaperQuestion, depth: number) => {
    const news = newsWords(standing.get(one.id)?.news ?? [], listed)
    const says = [...news, ...(one.unsaved ? [m.items_unsaved()] : [])]
    return (
      <CarryLine
        key={one.key}
        carry={one.item === null ? undefined : carry}
        stays={one.item?.status === 'voided'}
        of={{ kind: 'item', id: one.id }}
        name={nameOf(one.title)}
      >
        <ContentsLine
          id={one.id}
          name={<span title={one.title}>{nameOf(one.title)}</span>}
          depth={depth}
          chosen={opened === one.id}
          quiet={one.item?.status === 'voided'}
          mark={
            <>
              {says.length > 0 && <DueDot says={listed(says)} />}
              <StandingTag question={one} />
            </>
          }
          onPick={pick(() =>
            one.item === null
              ? go.toSetup(one.key, 'home', { into: one.groupId })
              : go.toQuestion(one.id),
          )}
        />
      </CarryLine>
    )
  }
  const group = (one: TreeGroup, level: number) => {
    const own = tree.ownOf(one.id)
    const kids = tree.kidsOf(one.id)
    const open = !folds.folded.has(one.id)
    const name = groupNameOf(one.name)
    return (
      <Fragment key={one.id}>
        {level === 0 && <ContentsGap />}
        <CarryLine carry={carry} of={{ kind: 'group', id: one.id }} name={name}>
          <ContentsLine
            id={one.id}
            name={<span title={one.name}>{name}</span>}
            depth={Math.max(0, level - 1)}
            strong={level === 0}
            small={level > 0}
            chosen={opened === one.id}
            figure={one.cap === null ? m.paper_noLimit() : trimAmount(one.cap)}
            fold={
              own.length + kids.length === 0
                ? null
                : { open, label: m.paper_fold({ name }), onToggle: () => folds.toggle(one.id) }
            }
            onPick={pick(() => go.toGroup(one.id))}
          />
        </CarryLine>
        {open && (
          <>
            {own.map((inner) => question(inner, level))}
            {kids.map((kid) => group(kid, level + 1))}
          </>
        )}
      </Fragment>
    )
  }
  const loose = tree.root === undefined ? [] : tree.ownOf(tree.root.id)
  return (
    <>
      <ContentsHead title={m.items_tab()} note={m.items_groupCap()} />
      <ContentsList label={m.items_tab()} follows={opened}>
        <ContentsLine
          id="all"
          name={m.paper_all()}
          chosen={opened === 'all'}
          tall
          onPick={() => go.toAll()}
        />
        <ContentsLine
          id="record"
          name={m.paper_record()}
          chosen={opened === 'record'}
          tall
          onPick={() => go.toRecord()}
        />
        {loose.length > 0 && <ContentsGap />}
        {loose.map((one) => question(one, 0))}
        {tree.root !== undefined && tree.kidsOf(tree.root.id).map((one) => group(one, 0))}
      </ContentsList>
    </>
  )
}
