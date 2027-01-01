import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useLoadFailure } from '@qualy/web-runtime'
import { AsyncSection, Feedback, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { OutlineRows } from '@qualy/ui/outline'
import { MAX_STAGE_PEOPLE } from '../../api/limits.ts'
import { PeoplePicker } from '@qualy/web-table/people-picker'
import { type Branch, questionsIn } from '../contents/question-tree.ts'
import type { ItemDto } from '../entry/model.ts'
import type { OpenTo } from './edits.ts'
import type { Stage } from './plan.ts'
import { isBare, type StagePeopleDto, useStageChoice, useStagePeople } from './use-stage-people.ts'
import type { Stages } from './use-stages.ts'
import * as m from '#messages'

// What and whom a stage is open to: everything and everybody, or only the
// questions and the people that are chosen here. It narrows filing and
// recording; reviewing goes on whatever is chosen.

const styles = stylex.create({
  group: { minWidth: 0 },
  head: { display: 'flex', alignItems: 'baseline', gap: 12, marginBlockEnd: 6 },
  title: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  all: { height: 28, marginInlineStart: 'auto', paddingInline: 6, fontSize: 13, fontWeight: 400 },
  grid: {
    display: 'grid',
    columnGap: 16,
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
  },
  line: {
    display: 'flex',
    minWidth: 0,
    minHeight: { default: 34, [breakpoints.phone]: 48 },
    alignItems: 'center',
    gap: 10,
    cursor: 'pointer',
  },
  words: { minWidth: 0, overflowWrap: 'anywhere' },
  quiet: { color: tokens.mutedForeground },
  none: { margin: 0, paddingBlock: 12, color: tokens.mutedForeground },
  note: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 160, [breakpoints.phone]: '100%' },
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  // the list scrolls within the window, under what is searched for and counted
  picker: {
    display: 'flex',
    height: 'min(460px, 54dvh)',
    marginBlockStart: -12,
    marginInline: -10,
  },
})

const EVERY = 'every'
const SOME = 'some'

/** the window both are chosen in: all of them or some, and what is said of that */
function Scoped({
  open,
  waits,
  title,
  stage,
  every,
  some,
  chosen,
  onChoose,
  act,
  note,
  disabled,
  onAct,
  onClose,
  children,
}: {
  open: boolean
  waits: boolean
  title: string
  stage: Stage
  every: string
  some: string
  chosen: boolean
  onChoose: (some: boolean) => void
  act: string
  note: string
  disabled: boolean
  onAct: () => void
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <FormDialog
      open={open}
      waits={waits}
      size="medium"
      restfulFocus
      title={title}
      description={m.stages_quoted({ name: stage.name })}
      onClose={onClose}
      footer={
        <>
          <span {...stylex.props(styles.note)}>{chosen && note}</span>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button disabled={disabled} onClick={onAct}>
            {act}
          </Button>
        </>
      }
    >
      <ToggleGroup
        aria-label={title}
        fill
        value={chosen ? SOME : EVERY}
        onValueChange={(next) => onChoose(next === SOME)}
      >
        <ToggleGroupItem value={EVERY}>{every}</ToggleGroupItem>
        <ToggleGroupItem value={SOME}>{some}</ToggleGroupItem>
      </ToggleGroup>
      {chosen && children}
    </FormDialog>
  )
}

export function ItemsDialog({
  open,
  work,
  id,
  onClose,
}: {
  open: boolean
  work: Stages
  id: string
  onClose: () => void
}) {
  const failures = useLoadFailure()
  const stage = work.stages.find((one) => one.id === id)!
  const { tree, items } = work
  // a group nothing is asked in has nothing to be chosen from
  const tops = tree.tops.filter((top: Branch<ItemDto>) => questionsIn(top).length > 0)
  const [some, setSome] = useState(stage.items.length > 0)
  const [picked, pick] = useState<ReadonlySet<string>>(new Set(stage.items))
  const turn = (ids: readonly string[], on: boolean) => {
    const next = new Set(picked)
    for (const one of ids)
      if (on) next.add(one)
      else next.delete(one)
    pick(next)
  }
  const group = (key: string, name: string | null, items: readonly ItemDto[]) => {
    const all = items.every((item) => picked.has(item.id))
    return (
      <section key={key} aria-label={name ?? m.stages_items()} {...stylex.props(styles.group)}>
        <div {...stylex.props(styles.head)}>
          {name !== null && <h3 {...stylex.props(styles.title)}>{name}</h3>}
          <Button
            variant="ghost"
            onClick={() =>
              turn(
                items.map((item) => item.id),
                !all,
              )
            }
            className={stylex.props(styles.all).className}
          >
            {all ? m.stages_pickNone() : m.stages_pickAll()}
          </Button>
        </div>
        <div {...stylex.props(styles.grid)}>
          {items.map((item) => (
            <label key={item.id} {...stylex.props(styles.line)}>
              <Checkbox
                checked={picked.has(item.id)}
                onCheckedChange={(on) => turn([item.id], on === true)}
              />
              <span {...stylex.props(styles.words, item.status === 'voided' && styles.quiet)}>
                {item.title}
              </span>
            </label>
          ))}
        </div>
      </section>
    )
  }
  return (
    <Scoped
      open={open}
      waits={some && items.isPending}
      title={m.stages_itemScope()}
      stage={stage}
      every={m.stages_allItems()}
      some={m.stages_onlyItems()}
      chosen={some}
      onChoose={setSome}
      act={some ? m.stages_takeItems({ count: picked.size }) : m.stages_takeAll()}
      note={m.stages_itemScopeNote()}
      disabled={some && picked.size === 0}
      onAct={() => {
        work.put(id, { items: some ? [...picked] : [] })
        onClose()
      }}
      onClose={onClose}
    >
      <AsyncSection
        pending={items.isPending && !items.isError}
        error={items.isError && items.data === undefined ? failures.of(items.error) : null}
        retrying={items.isFetching}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void items.refetch()}
        skeleton={<OutlineRows single lead="box" rows={6} />}
      >
        {tree.loose.length > 0 && group('loose', null, tree.loose)}
        {tops.map((top) => group(top.id, top.name, questionsIn(top)))}
        {tree.loose.length + tops.length === 0 && (
          <p {...stylex.props(styles.none)}>{m.stages_noItems()}</p>
        )}
      </AsyncSection>
    </Scoped>
  )
}

export function PeopleDialog({
  open,
  work,
  id,
  onClose,
}: {
  open: boolean
  work: Stages
  id: string
  onClose: () => void
}) {
  const failures = useLoadFailure()
  const read = useStagePeople(work.batch.id, id)
  const stage = work.stages.find((one) => one.id === id)!
  const begun = work.edits.get(id)?.people
  const [some, setSome] = useState(stage.admits !== null)
  const done = (people: OpenTo | null | undefined) => {
    work.put(id, { people })
    onClose()
  }
  const shell = {
    open,
    waits: some && read.isPending,
    title: m.stages_peopleScope(),
    stage,
    every: m.stages_everybody(),
    some: m.stages_onlyPeople(),
    chosen: some,
    onChoose: setSome,
    note: m.stages_peopleScopeNote(),
    onClose,
  }
  const { data } = read
  return data === undefined || !some ? (
    <Scoped
      {...shell}
      act={m.stages_takeAll()}
      disabled={some}
      // it is open to everybody already where nothing else is kept
      onAct={() => done(null)}
    >
      <AsyncSection
        pending={read.isPending && !read.isError}
        error={read.isError ? failures.of(read.error) : null}
        retrying={read.isFetching}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void read.refetch()}
        skeleton={<OutlineRows single lead="box" rows={6} />}
      >
        {null}
      </AsyncSection>
    </Scoped>
  ) : (
    <Choosing {...{ shell, work, data, begun, done }} />
  )
}

/** once it is known who there is to choose from, and whom it is open to */
function Choosing({
  shell,
  work,
  data,
  begun,
  done,
}: {
  shell: Omit<Parameters<typeof Scoped>[0], 'act' | 'disabled' | 'onAct' | 'children'>
  work: Stages
  data: StagePeopleDto
  begun: OpenTo | null | undefined
  done: (people: OpenTo | null | undefined) => void
}) {
  const number = useTerm(authTerms.businessNumber)
  const { choosing, inUnit, found, byNumber, resolve, settle } = useStageChoice(
    work.batch.id,
    data,
    begun,
  )
  const { many } = choosing
  const over = many > MAX_STAGE_PEOPLE
  return (
    <Scoped
      {...shell}
      note={over ? m.stages_peopleMost({ count: MAX_STAGE_PEOPLE }) : shell.note}
      act={m.stages_takePeople({ count: many })}
      disabled={many === 0 || over || resolve.isPending}
      onAct={() =>
        settle((chosen) => {
          const kept = new Set(data.people.map(({ participantId }) => participantId))
          // the ones it is open to already are nothing to save
          done(
            kept.size === chosen.ids.length && chosen.ids.every((one) => kept.has(one))
              ? undefined
              : chosen,
          )
        })
      }
    >
      <div {...stylex.props(styles.picker)}>
        <PeoplePicker
          choosing={choosing}
          idOf={(person) => person.participantId}
          lineOf={(person) => ({ name: person.name, number: person.businessNo, note: null })}
          may={() => true}
          bare={isBare}
          inUnit={inUnit}
          found={found}
          byNumber={byNumber}
          words={{
            title: m.stages_who(),
            seek: m.office_seekWhom({ number }),
            number,
            everybody: m.stages_everybody(),
            can: (count) => m.stages_howMany({ count }),
            canGroup: m.stages_foundGroup(),
            cannotGroup: m.office_cannotGroup(),
            missing: m.stages_notOnRoster(),
          }}
        />
      </div>
      {resolve.isError && <Feedback message={m.stages_peopleFailed()} />}
    </Scoped>
  )
}
