import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, PlusIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'

import { MAX_STAGES_PER_ROUTE } from '../../../api.ts'
import { type ItemOptions } from '../options.ts'
import { type StageDraft } from '../StageSheet.tsx'
import { PartCount } from './PartCount.tsx'
import { RouteReach } from './RouteReach.tsx'
import { CardFoot, EmptyRow, FootAction, FormCard, FormPart, ProblemLine, Tag } from './Rows.tsx'
import { form } from './form.stylex.ts'
import { levelsAsked, stagesOn, stageSettled, type EditorProblem } from './model.ts'
import { type Question } from './use-question.ts'
import { problemWords } from './words.ts'
import * as m from '#messages'

// One route a record walks, a line to a step, in the order it walks them.
//
// A step is composed in its panel and only joins the route once it is
// whole, so the route never holds one that cannot review anything. What a
// line can still say about a whole step is that some unit at its level has
// nobody to do the reviewing - which is about the round's people, not about
// the step, and is said in amber without holding the save.
//
// A step can be put anywhere: on the line between two of them there is a
// place to insert one, shown where a pointer rests or the keyboard lands.
// Where there is nothing to point with, a new step's place is chosen in its
// panel, like everywhere else.

const styles = stylex.create({
  list: { display: 'flex', flexDirection: 'column', margin: 0, padding: 0, listStyleType: 'none' },
  item: {
    position: 'relative',
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  step: {
    display: 'grid',
    width: '100%',
    minWidth: 0,
    minHeight: 44,
    gridTemplateColumns: {
      default: '20px minmax(0, 1fr) minmax(0, 1.4fr) minmax(0, 0.9fr) 14px',
      [form.narrow]: '20px minmax(0, 1fr) 14px',
    },
    alignItems: 'center',
    columnGap: 12,
    rowGap: 4,
    paddingInline: 14,
    paddingBlock: 7,
    fontFamily: 'inherit',
    fontSize: 13,
    textAlign: 'start',
    color: 'inherit',
    borderWidth: 0,
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 55%, transparent)`,
    },
    cursor: 'pointer',
  },
  mark: {
    display: 'inline-flex',
    width: 20,
    height: 20,
    boxSizing: 'border-box',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '9999px',
    backgroundColor: tokens.foreground,
    color: tokens.background,
    fontSize: 11,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  markBad: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: tokens.danger,
    color: tokens.danger,
  },
  markWarn: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: tokens.warning,
    color: tokens.warningForeground,
  },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  unnamed: { color: tokens.mutedForeground },
  who: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 4,
    color: tokens.mutedForeground,
    gridColumn: { default: null, [form.narrow]: '2 / -1' },
    gridRow: { default: null, [form.narrow]: '2' },
  },
  // a reassurance, so it is what goes where there is no room: a step that
  // some unit has nobody for says so in a line of its own at any width
  coverage: {
    display: { default: 'block', [form.narrow]: 'none' },
    minWidth: 0,
    fontSize: 12,
    lineHeight: 1.4,
    color: tokens.mutedForeground,
    textAlign: 'end',
    textWrap: 'pretty',
  },
  problem: {
    gridColumn: '2 / -1',
    fontSize: 12,
    lineHeight: 1.5,
    textWrap: 'pretty',
  },
  bad: { color: tokens.danger },
  warn: { color: tokens.warningForeground },
  chevron: { width: 14, height: 14, color: tokens.mutedForeground },
  icon: { width: 14, height: 14 },
  // a fault of the route as a whole, under its last step
  loose: {
    paddingInline: 14,
    paddingBlock: 8,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  // ---- a place to insert a step ------------------------------------------
  // The mark sits on the line between two steps, over the column of their
  // numbers. It answers to a rest anywhere on the step below it, and takes
  // no room, so pointing at a route moves nothing in it.
  insert: {
    position: 'absolute',
    zIndex: 1,
    top: -10,
    left: 14,
    display: { default: 'inline-flex', '@media (hover: none)': 'none' },
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 0,
    borderRadius: '9999px',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: { default: tokens.border, ':hover': tokens.foreground },
    backgroundColor: { default: tokens.background, ':hover': tokens.foreground },
    color: { default: tokens.mutedForeground, ':hover': tokens.background },
    opacity: {
      default: 0,
      ':focus-visible': 1,
      [stylex.when.ancestor(':hover')]: 1,
    },
    transitionProperty: 'opacity',
    transitionDuration: '120ms',
    cursor: 'pointer',
  },
  insertIcon: { width: 12, height: 12 },
})

export function RoutePart({
  question,
  chain,
  options,
  attempted,
  actions,
}: {
  question: Question
  chain: 'normal' | 'escalation'
  options: ItemOptions
  attempted: boolean
  /** what can be done to the route as a whole, at the far end of its heading */
  actions?: ReactNode
}) {
  const { draft, batchId, problems } = question
  const area = chain === 'normal' ? ('review' as const) : ('escalation' as const)
  const steps = stagesOn(draft, chain)
  const title = (chain === 'normal' ? m.items_reviewChain : m.items_escalationTitle)()
  const problemOf = (key: string) =>
    problems.find((one) => one.entity?.kind === 'stage' && one.entity.key === key)
  // a fault of the route as a whole: that it has no step, that it has too many
  const loose = problems.find((one) => one.block === area && one.entity === undefined)
  // a route holds so many steps and no more; past that there is nowhere to
  // put one, so no place offers itself (the save would be refused anyway)
  const full = steps.length >= MAX_STAGES_PER_ROUTE
  const reach = levelsAsked(draft, chain)
  const nameOf = (stage: StageDraft) =>
    stage.label.trim() === '' ? m.items_stageUnnamed() : stage.label.trim()

  return (
    <FormPart
      title={title}
      area={area}
      block={area}
      testId={chain === 'normal' ? 'review-chain' : 'escalation-chain'}
      {...(chain === 'escalation' ? { note: m.items_escalationWhen() } : {})}
      count={<PartCount problems={problems} area={area} attempted={attempted} />}
      actions={actions}
    >
      <FormCard testId={`chain-${chain}`} data={{ 'data-steps': steps.length, 'data-full': full }}>
        {steps.length === 0 && (
          <EmptyRow testId="chain-empty">
            {/* what having no route means is said once, where the route
                would be: nobody can appeal, and no reviewer can ask for a
                second look */}
            {chain === 'normal' ? (
              m.items_problemStagesRequired()
            ) : (
              <span data-testid="no-appeal-route">
                {loose === undefined ? m.items_escalationNone() : problemWords(loose)}
              </span>
            )}
          </EmptyRow>
        )}
        <ol aria-label={title} {...stylex.props(styles.list)}>
          {steps.map((stage, index) => {
            const problem = problemOf(stage.key)
            return (
              <li key={stage.key} {...stylex.props(styles.item, stylex.defaultMarker())}>
                {index > 0 && !full && (
                  <button
                    type="button"
                    {...stylex.props(styles.insert)}
                    onClick={() => question.addStage(chain, index)}
                    data-testid="chain-insert"
                    data-at={index}
                    aria-label={(chain === 'normal'
                      ? m.items_stageInsert
                      : m.items_escalationInsert)({ n: index + 1, name: nameOf(stage) })}
                  >
                    <PlusIcon aria-hidden {...stylex.props(styles.insertIcon)} />
                  </button>
                )}
                <Step
                  stage={stage}
                  index={index}
                  options={options}
                  problem={problem}
                  covered={question.coverageOf(stage)}
                  onOpen={() => question.setSheet({ kind: 'stage', key: stage.key })}
                />
              </li>
            )
          })}
        </ol>
        {steps.length > 0 && loose?.tone === 'error' && (
          <div {...stylex.props(styles.loose)}>
            <ProblemLine testId="block-problem" code={loose.code} block={area}>
              {problemWords(loose)}
            </ProblemLine>
          </div>
        )}
        <CardFoot>
          <FootAction
            icon={<PlusIcon aria-hidden {...stylex.props(styles.icon)} />}
            label={
              full
                ? m.items_problemStagesTooMany({ max: MAX_STAGES_PER_ROUTE })
                : (chain === 'normal' ? m.items_stageAdd : m.items_escalationAddStep)()
            }
            disabled={full}
            testId="chain-add"
            onClick={() => question.addStage(chain)}
          />
        </CardFoot>
      </FormCard>
      {reach !== null && <RouteReach batchId={batchId} chain={chain} levels={reach} />}
    </FormPart>
  )
}

/** one step: what it is called, who takes it, and whether every unit has somebody */
function Step({
  stage,
  index,
  options,
  problem,
  covered,
  onOpen,
}: {
  stage: StageDraft
  index: number
  options: ItemOptions
  problem: EditorProblem | undefined
  /** the units the step asks in, and how many of them have nobody; undefined until read */
  covered: { units: number; missing: number } | undefined
  onOpen: () => void
}) {
  const bad = problem?.tone === 'error'
  const warn = !bad && problem !== undefined
  const named = stage.label.trim() !== ''
  const roles = options.roles.filter((role) =>
    stage.kind === 'roleAt' ? stage.roleIds.includes(role.id) : role.id === stage.roleId,
  )
  return (
    <button
      type="button"
      {...stylex.props(styles.step)}
      onClick={onOpen}
      data-testid="chain-step"
      data-stage-key={stage.key}
      data-step-complete={!bad}
      data-problem={problem?.code}
      data-tone={bad ? 'error' : warn ? 'pending' : 'ok'}
      data-participation={stage.participation}
      data-uncovered={covered?.missing ?? 0}
    >
      <span
        aria-hidden
        {...stylex.props(styles.mark, bad && styles.markBad, warn && styles.markWarn)}
      >
        {index + 1}
      </span>
      <span {...stylex.props(styles.name, !named && styles.unnamed)}>
        {/* the mark says which step this is; a reader who cannot see it
            hears it first */}
        <VisuallyHidden>{m.items_stagePositionOption({ n: index + 1 })} </VisuallyHidden>
        {named ? stage.label.trim() : m.items_stageUnnamed()}
      </span>
      <span {...stylex.props(styles.who)}>
        {stageSettled(stage, options) && (
          <>
            <span>
              {stage.kind === 'roleAt'
                ? (options.orgTypes.find((one) => one.id === stage.nodeTypeId)?.name ?? '')
                : m.items_stageWalkUp()}
            </span>
            {roles.map((role) => (
              <Tag key={role.id}>{role.name}</Tag>
            ))}
            {stage.chain === 'escalation' && stage.participation === 'all' && (
              <span>{m.items_stageRuleAll()}</span>
            )}
          </>
        )}
      </span>
      <span {...stylex.props(styles.coverage)} data-testid="step-coverage">
        {problem === undefined && covered !== undefined
          ? covered.units === 0
            ? m.items_reviewNoUnits()
            : m.items_reviewCovered({ count: covered.units })
          : ''}
      </span>
      <ChevronRightIcon aria-hidden {...stylex.props(styles.chevron)} />
      {problem !== undefined && (
        <span
          {...stylex.props(styles.problem, bad ? styles.bad : styles.warn)}
          role={bad ? 'alert' : undefined}
          data-testid="step-problem"
          data-code={problem.code}
        >
          {problemWords(problem)}
        </span>
      )}
    </button>
  )
}
