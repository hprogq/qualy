import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import { stagesOn } from '../editor/draft/writing.ts'
import type { ItemOptions } from '../options.ts'
import type { Ask } from '../paper/asks.ts'
import type { Previewed } from '../preview/previewed.ts'
import type { StageDraft } from '../editor/draft/shape.ts'
import { Part, Quiet } from './Part.tsx'
import type { Stranded } from './staffing-reads.ts'
import type { Staffing } from './use-staffing.ts'
import { takenBy } from './taken-by.ts'
import * as m from '#messages'

// The way a claim to a question goes: its steps one under another, each with
// whoever takes it, and with what of it waits for somebody to see to it.

const styles = stylex.create({
  way: { marginBlockStart: { default: 24, ':first-child': 0 } },
  heading: {
    margin: 0,
    fontSize: { default: 13, [breakpoints.phone]: 15 },
    lineHeight: '20px',
    fontWeight: 600,
  },
  note: { marginInlineStart: 9, fontWeight: 400, color: tokens.surfaceMutedForeground },
  says: { margin: 0, marginBlockStart: 4, color: tokens.surfaceMutedForeground },
  steps: { margin: 0, marginBlockStart: 10, padding: 0, listStyle: 'none' },
  step: {
    position: 'relative',
    display: 'flex',
    gap: 12,
    paddingBlockEnd: { default: 16, ':last-child': 0 },
  },
  ring: {
    display: 'grid',
    width: 22,
    height: 22,
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: '50%',
    fontSize: 11.5,
    lineHeight: 1,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 2px color-mix(in oklab, ${tokens.foreground} 26%, ${tokens.surface})`,
  },
  rule: {
    position: 'absolute',
    insetInlineStart: 10,
    insetBlock: '25px 3px',
    width: 2,
    borderRadius: 1,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 11%, transparent)`,
  },
  words: { minWidth: 0 },
  name: { fontWeight: 600, overflowWrap: 'anywhere' },
  tag: {
    display: 'inline-block',
    marginInlineStart: 7,
    paddingInline: 6,
    borderRadius: 5,
    fontSize: 12,
    lineHeight: '19px',
    fontWeight: 500,
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  by: {
    display: 'block',
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: { default: '19px', [breakpoints.phone]: '21px' },
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
  },
  unset: { color: tokens.warningForeground },
  lack: {
    display: 'inline-flex',
    minHeight: { default: 20, [breakpoints.phone]: 40 },
    alignItems: 'center',
    gap: 3,
    marginBlockStart: { default: 3, [breakpoints.phone]: 0 },
    padding: 0,
    borderWidth: 0,
    borderRadius: 3,
    fontFamily: 'inherit',
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: '20px',
    textAlign: 'start',
    color: tokens.warningForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.warningForeground} 35%, transparent)`,
    textUnderlineOffset: 4,
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  goes: { width: 13, height: 13, flexShrink: 0 },
})

/** something that waits for somebody to see to it, and leads to all there is to know of it */
export function Lack({ children, onOpen }: { children: ReactNode; onOpen: () => void }) {
  return (
    <button type="button" aria-haspopup="dialog" onClick={onOpen} {...stylex.props(styles.lack)}>
      {children}
      <ChevronRightIcon aria-hidden {...stylex.props(styles.goes)} />
    </button>
  )
}

function Way({
  name,
  stages,
  options,
  staffing,
  stranded,
  none,
  ask,
  onStranded,
}: {
  name: string
  stages: readonly StageDraft[]
  options: ItemOptions
  staffing: Staffing
  stranded: ReactNode
  /** what is said where there are no steps */
  none: string
  ask: Ask
  onStranded: () => void
}) {
  const listed = useList()
  return (
    <section aria-label={name} {...stylex.props(styles.way)}>
      <h4 {...stylex.props(styles.heading)}>
        {name}
        {stages.length > 0 && (
          <span {...stylex.props(styles.note)}>
            {m.question_stepsNote({ count: stages.length })}
          </span>
        )}
      </h4>
      {stranded !== null && <Lack onOpen={onStranded}>{stranded}</Lack>}
      {stages.length === 0 ? (
        <p {...stylex.props(styles.says)}>{none}</p>
      ) : (
        <ol {...stylex.props(styles.steps)}>
          {stages.map((stage, at) => {
            const by = takenBy(stage, options, listed)
            const vacant = staffing.vacantAt(stage)
            const level = options.orgTypes.find(({ id }) => id === stage.nodeTypeId)?.name
            return (
              <li key={stage.key} {...stylex.props(styles.step)}>
                {at < stages.length - 1 && <span aria-hidden {...stylex.props(styles.rule)} />}
                <span aria-hidden {...stylex.props(styles.ring)}>
                  {at + 1}
                </span>
                <span {...stylex.props(styles.words)}>
                  <span {...stylex.props(styles.name)}>
                    {stage.label.trim() === '' ? m.question_stepUnnamed() : stage.label}
                  </span>
                  {stage.chain === 'escalation' && stage.participation === 'all' && (
                    <span {...stylex.props(styles.tag)}>{m.question_together()}</span>
                  )}
                  <span {...stylex.props(styles.by, by === null && styles.unset)}>
                    {by ?? m.question_stepNobody()}
                  </span>
                  {vacant !== null && (
                    <Lack onOpen={() => ask({ kind: 'vacant', step: vacant })}>
                      {m.question_lacks({
                        count: vacant.vacant.length,
                        level: level ?? m.paper_units(),
                      })}
                    </Lack>
                  )}
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

export function WayPart({
  reading: { draft, item },
  options,
  staffing,
  ask,
  onEdit,
}: {
  reading: Previewed
  options: ItemOptions
  staffing: Staffing
  ask: Ask
  onEdit?: (() => void) | undefined
}) {
  const { mode, participant } = draft
  const seen = (route: 'normal' | 'escalation', of: Stranded | null) => ({
    stranded:
      of === null
        ? null
        : (route === 'normal' ? m.question_cannotSubmit : m.question_cannotAppeal)({
            count: of.people,
          }),
    onStranded: () =>
      ask({
        kind: 'stranded',
        route,
        of: { title: item?.title ?? draft.title, levels: of?.levels ?? [] },
      }),
  })
  const given = { options, staffing, ask }
  return (
    <Part
      name={m.items_reviewChain()}
      onEdit={mode === 'review' ? onEdit : undefined}
      data-testid="question-way"
    >
      {mode === 'automatic' ? (
        <Quiet>{m.question_noReviewAutomatic()}</Quiet>
      ) : mode === 'direct' ? (
        <Quiet>{m.question_noReviewDirect()}</Quiet>
      ) : (
        <>
          <Way
            name={m.question_first()}
            // nobody files, so nothing walks the ordinary way
            stages={participant ? stagesOn(draft, 'normal') : []}
            none={participant ? m.question_noFirst() : m.question_noReviewStaff()}
            {...given}
            {...seen('normal', staffing.stranded.normal)}
          />
          <Way
            name={m.question_again()}
            stages={stagesOn(draft, 'escalation')}
            none={m.question_noAgain()}
            {...given}
            {...seen('escalation', staffing.stranded.escalation)}
          />
        </>
      )}
    </Part>
  )
}
