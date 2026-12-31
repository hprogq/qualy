import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { ChooseWindow } from '@qualy/ui/choose-window'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Marked } from '@qualy/web-table/marked'
import { Seek } from '@qualy/web-table/seek'
import { Choice } from '../../Choice.tsx'
import type { StageDraft } from '../../editor/draft/shape.ts'
import { routeKeyOf, routesInUse } from '../../editor/routes.ts'
import type { ItemOptions } from '../../options.ts'
import { groupNameOf, nameOf } from '../../paper/words.ts'
import type { Setup } from '../setup.ts'
import { StepRule } from './FlowWay.tsx'
import { stepNamed } from './steps.ts'
import * as m from '#messages'

// The ways through review the other questions of the round go already, each
// with every step of it and who else goes it: far fewer than there are
// questions, and most new ones go one of them too.

const ALL = 'all'

const styles = stylex.create({
  filter: { width: { default: 150, [breakpoints.phone]: 118 }, flexShrink: 0 },
  heading: {
    margin: 0,
    marginBlockStart: { default: 24, ':first-child': 0 },
    fontSize: 15,
    lineHeight: '22px',
    fontWeight: 600,
  },
  count: {
    marginInlineStart: 7,
    fontWeight: 500,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  none: {
    margin: 0,
    marginBlockStart: 10,
    lineHeight: '23px',
    color: tokens.surfaceMutedForeground,
  },
  steps: { margin: 0, marginBlockStart: 14, padding: 0, listStyle: 'none' },
  step: {
    position: 'relative',
    display: 'flex',
    gap: 14,
    paddingBlockEnd: { default: 20, ':last-child': 0 },
  },
  line: {
    position: 'absolute',
    insetInlineStart: 11,
    insetBlockStart: 29,
    insetBlockEnd: 5,
    width: 2,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 11%, ${tokens.surface})`,
  },
  node: {
    display: 'grid',
    width: 24,
    height: 24,
    boxSizing: 'border-box',
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: '50%',
    fontSize: 12,
    lineHeight: 1,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    boxShadow: `inset 0 0 0 2px color-mix(in oklab, ${tokens.foreground} 20%, transparent)`,
  },
  words: { minWidth: 0 },
  name: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    lineHeight: '23px',
    fontWeight: 600,
  },
  tag: {
    paddingInline: 6,
    borderRadius: 5,
    fontSize: 11.5,
    lineHeight: '18px',
    fontWeight: 500,
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  rule: {
    display: 'block',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
  },
  uses: { margin: 0, marginBlockStart: 11 },
  use: {
    display: 'flex',
    gap: 18,
    marginBlockStart: { default: 7, ':first-child': 0 },
    lineHeight: '23px',
  },
  group: { width: 96, flexShrink: 0, overflowWrap: 'anywhere', color: tokens.mutedForeground },
  titles: {
    minWidth: 0,
    margin: 0,
    overflowWrap: 'anywhere',
    color: tokens.surfaceMutedForeground,
  },
})

const on = (stages: readonly StageDraft[], chain: StageDraft['chain']) =>
  stages.filter((stage) => stage.chain === chain)

function Steps({
  name,
  steps,
  options,
  none,
}: {
  name: string
  steps: readonly StageDraft[]
  options: ItemOptions
  none: string
}) {
  return (
    <>
      <h3 {...stylex.props(styles.heading)}>
        {name}
        <span {...stylex.props(styles.count)}>{steps.length}</span>
      </h3>
      {steps.length === 0 ? (
        <p {...stylex.props(styles.none)}>{none}</p>
      ) : (
        <ol {...stylex.props(styles.steps)}>
          {steps.map((step, at) => (
            <li key={step.key} {...stylex.props(styles.step)}>
              {at < steps.length - 1 && <span aria-hidden {...stylex.props(styles.line)} />}
              <span aria-hidden {...stylex.props(styles.node)}>
                {at + 1}
              </span>
              <span {...stylex.props(styles.words)}>
                <span {...stylex.props(styles.name)}>
                  {stepNamed(step)}
                  {step.chain === 'escalation' && step.participation === 'all' && (
                    <span {...stylex.props(styles.tag)}>{m.question_together()}</span>
                  )}
                </span>
                <span {...stylex.props(styles.rule)}>
                  <StepRule step={step} options={options} />
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </>
  )
}

export function ReuseWindow({
  setup: { work, question, options },
  open,
  onClose,
}: {
  setup: Setup
  /** false while it goes away */
  open: boolean
  onClose: () => void
}) {
  const listed = useList()
  const { items, tree } = work
  const { draft, item } = question
  const [find, setFind] = useState('')
  const [groupId, setGroupId] = useState(ALL)
  const [looked, setLooked] = useState<string | null>(null)
  const sought = find.trim().toLowerCase()
  const current = routeKeyOf(draft.stages)
  const routes = useMemo(
    () =>
      routesInUse(
        items.filter(({ id }) => id !== item?.id),
        options,
      ),
    [items, item?.id, options],
  )
  const groupIdOf = useMemo(() => new Map(items.map((one) => [one.id, one.scoreGroupId])), [items])
  /** the groups that add up into the total, which every other lies in */
  const outer = tree.root === undefined ? [] : tree.kidsOf(tree.root.id)
  const outerOf = (id: string): string => {
    let at = tree.groupOf(groupIdOf.get(id) ?? '')
    while (at !== undefined && at.parentGroupId !== null && at.parentGroupId !== tree.root?.id) {
      at = tree.groupOf(at.parentGroupId)
    }
    return at?.id ?? ''
  }
  const shown = routes.flatMap((route) => {
    const questions = route.questions.filter(
      ({ id, title }) =>
        (groupId === ALL || outerOf(id) === groupId) && title.toLowerCase().includes(sought),
    )
    const named = route.stages.some(
      ({ label }) => sought !== '' && label.toLowerCase().includes(sought),
    )
    return questions.length === 0 && !(named && groupId === ALL)
      ? []
      : [{ ...route, found: questions }]
  })
  const at = shown.find(({ key }) => key === looked) ?? shown[0]
  const nameOfRoute = (stages: readonly StageDraft[]) => {
    const names = on(stages, 'normal').map(stepNamed)
    return names.length === 0 ? m.setup_reuseDirect() : listed(names)
  }
  const usesOf = (questions: readonly { readonly id: string; readonly title: string }[]) => {
    const by = new Map<string, string[]>()
    for (const { id, title } of questions) {
      const group = outerOf(id)
      by.set(group, [...(by.get(group) ?? []), nameOf(title)])
    }
    return [...by]
  }
  return (
    <ChooseWindow
      open={open}
      testId="reuse-window"
      title={m.setup_reuseTitle()}
      seek={<Seek whole label={m.setup_reuseSeek()} sought={find} onSeek={setFind} />}
      {...(outer.length > 1
        ? {
            filter: (
              <Choice
                aria-label={m.items_fieldGroup()}
                value={groupId}
                xstyle={styles.filter}
                options={[
                  { value: ALL, label: m.setup_allGroups() },
                  ...outer.map(({ id, name }) => ({ value: id, label: groupNameOf(name) })),
                ]}
                onChange={setGroupId}
              />
            ),
          }
        : {})}
      label={m.items_reviewChain()}
      lines={shown.map(({ key, stages, questions, found }) => {
        const first = found[0] ?? questions[0]
        return {
          key,
          name: nameOfRoute(stages),
          tag: key === current ? m.setup_reuseCurrent() : undefined,
          says:
            questions.length === 1 ? (
              <Marked text={nameOf(first?.title ?? '')} sought={find.trim()} />
            ) : (
              m.setup_reuseUses({ name: nameOf(first?.title ?? ''), count: questions.length })
            ),
        }
      })}
      at={at?.key ?? null}
      onLook={setLooked}
      none={routes.length === 0 ? m.setup_reuseNone() : m.setup_reuseNoMatch()}
      detail={m.items_reviewChain()}
      foot={{
        says:
          at === undefined
            ? null
            : at.key === current
              ? m.setup_reuseSame()
              : draft.stages.length === 0
                ? null
                : m.setup_reuseReplaces(),
        ready: false,
        key: m.setup_reuse(),
        disabled: at === undefined || at.key === current,
        onAct: () => {
          if (at !== undefined) question.takeRoute(at.stages)
          onClose()
        },
      }}
      onClose={onClose}
    >
      {at !== undefined && (
        <>
          <Steps
            name={m.setup_steps()}
            steps={on(at.stages, 'normal')}
            options={options}
            none={m.setup_reuseDirect()}
          />
          <Steps
            name={m.setup_stepsAgain()}
            steps={on(at.stages, 'escalation')}
            options={options}
            none={m.setup_stepsAgainNone()}
          />
          <h3 {...stylex.props(styles.heading)}>
            {m.setup_reuseItems()}
            <span {...stylex.props(styles.count)}>{at.questions.length}</span>
          </h3>
          <dl {...stylex.props(styles.uses)}>
            {usesOf(at.questions).map(([group, titles]) => (
              <div key={group} {...stylex.props(styles.use)}>
                <dt {...stylex.props(styles.group)}>
                  {group === (tree.root?.id ?? '') || group === ''
                    ? m.items_groupWhole()
                    : groupNameOf(tree.groupOf(group)?.name ?? '')}
                </dt>
                <dd {...stylex.props(styles.titles)}>{listed(titles)}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </ChooseWindow>
  )
}
