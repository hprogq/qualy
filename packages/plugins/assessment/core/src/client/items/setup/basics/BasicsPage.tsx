import { useEffect, useId, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, type LucideIcon, PencilLineIcon, StampIcon, UsersIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Written } from '@qualy/ui/written'
import { useFinePointer } from '../../../review/pointer.ts'
import { TITLE_MOST } from '../../editor/draft/reading.ts'
import type { Mode } from '../../editor/draft/shape.ts'
import { problemWords } from '../../editor/words.ts'
import { PageRoom } from '../PageRoom.tsx'
import { PickCard } from '../PickCard.tsx'
import type { Setup } from '../setup.ts'
import { setupPage } from '../shape.stylex.ts'
import * as m from '#messages'

// What a question is: its name and what it says to whoever files under it,
// how a claim to it comes to count, and who files it.

const styles = stylex.create({
  label: {
    display: 'block',
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  // the line under what is written says that it can be, and where
  field: {
    display: 'block',
    marginBlockStart: { default: 0, ':not(:first-child)': 24 },
  },
  line: {
    display: 'block',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: {
      default: tokens.border,
      ':hover': `color-mix(in oklab, ${tokens.foreground} 40%, transparent)`,
      ':focus-within': tokens.foreground,
    },
    boxShadow: { default: 'none', ':focus-within': `0 1px 0 ${tokens.foreground}` },
    transitionProperty: 'border-color, box-shadow',
    transitionDuration: '150ms',
  },
  missing: { borderBlockEndColor: { default: marks.due, ':focus-within': tokens.foreground } },
  name: {
    paddingBlock: { default: '5px 12px', [breakpoints.phone]: '3px 10px' },
    fontSize: { default: 32, [breakpoints.phone]: 24 },
    lineHeight: { default: '44px', [breakpoints.phone]: '34px' },
    fontWeight: 600,
    letterSpacing: '-0.02em',
  },
  says: {
    paddingBlock: '6px 11px',
    fontSize: { default: 15.5, [breakpoints.phone]: 16 },
    lineHeight: { default: '26px', [breakpoints.phone]: '27px' },
  },
  part: { marginBlockStart: { default: 42, [breakpoints.phone]: 32 }, padding: 0, borderWidth: 0 },
  heading: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 10,
    fontSize: 16,
    lineHeight: '24px',
    fontWeight: 600,
  },
  note: { fontSize: 13, fontWeight: 400, color: tokens.mutedForeground },
  owes: { fontSize: 13, fontWeight: 400, color: tokens.warningForeground },
  modes: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(3, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    gap: { default: 12, [setupPage.middling]: 10, [setupPage.narrow]: 10, [breakpoints.phone]: 0 },
    marginBlockStart: { default: 14, [breakpoints.phone]: 4 },
  },
  doors: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    gap: { default: 12, [breakpoints.phone]: 0 },
    marginBlockStart: { default: 14, [breakpoints.phone]: 4 },
  },
  // what happens to a claim, one thing after another
  steps: { display: 'flex' },
  step: {
    position: 'relative',
    width: 40,
    textAlign: 'center',
    marginInlineStart: { default: 0, ':not(:first-child)': 22 },
    '::before': {
      content: { default: 'none', ':not(:first-child)': '""' },
      position: 'absolute',
      insetInlineStart: -18,
      insetBlockStart: 19,
      width: 14,
      height: 2,
      borderRadius: 1,
      backgroundColor: `color-mix(in oklab, ${tokens.foreground} 16%, transparent)`,
    },
  },
  seat: {
    display: 'grid',
    width: 40,
    height: 40,
    placeItems: 'center',
    borderRadius: 13,
    color: tokens.mutedForeground,
    backgroundColor: tokens.surfaceMuted,
    transitionProperty: 'color, background-color',
    transitionDuration: '180ms',
  },
  seatOn: { color: tokens.foreground },
  counts: { borderRadius: '50%' },
  countsOn: { color: tokens.background, backgroundColor: marks.settled },
  glyph: { width: 18, height: 18, strokeWidth: 1.9 },
  tick: { width: 18, height: 18, strokeWidth: 3 },
  does: {
    display: 'block',
    marginBlockStart: 5,
    fontSize: 12,
    lineHeight: '16px',
    color: tokens.mutedForeground,
  },
  doesOn: { color: tokens.foreground },
})

type Step = 'file' | 'judge' | 'count'
const STEP: Readonly<Record<Step, { readonly icon: LucideIcon; readonly name: () => string }>> = {
  file: { icon: PencilLineIcon, name: m.setup_stepFile },
  judge: { icon: StampIcon, name: m.setup_stepJudge },
  count: { icon: CheckIcon, name: m.setup_stepCount },
}

const MODES: readonly {
  readonly mode: Mode
  readonly name: () => string
  readonly says: () => string
  readonly steps: readonly Step[]
}[] = [
  {
    mode: 'review',
    name: m.setup_modeReview,
    says: m.setup_modeReviewSays,
    steps: ['file', 'judge', 'count'],
  },
  {
    mode: 'direct',
    name: m.items_modeDirect,
    says: m.setup_modeDirectSays,
    steps: ['file', 'count'],
  },
  {
    mode: 'automatic',
    name: m.items_modeAutomatic,
    says: m.setup_modeAutomaticSays,
    steps: ['count'],
  },
]

function Steps({ steps, chosen }: { steps: readonly Step[]; chosen: boolean }) {
  return (
    <span {...stylex.props(styles.steps)}>
      {steps.map((step) => {
        const { icon: Icon, name } = STEP[step]
        const counts = step === 'count'
        return (
          <span key={step} {...stylex.props(styles.step)}>
            <span
              {...stylex.props(
                styles.seat,
                counts && styles.counts,
                chosen && (counts ? styles.countsOn : styles.seatOn),
              )}
            >
              <Icon {...stylex.props(counts ? styles.tick : styles.glyph)} />
            </span>
            <span {...stylex.props(styles.does, chosen && styles.doesOn)}>{name()}</span>
          </span>
        )
      })}
    </span>
  )
}

const DOORS = [
  {
    door: 'participant',
    icon: PencilLineIcon,
    name: m.setup_doorOwn,
    says: m.setup_doorOwnSays,
  },
  {
    door: 'administrative',
    icon: UsersIcon,
    name: m.items_channelAdministrative,
    says: m.setup_doorOfficeSays,
  },
] as const

export function BasicsPage({ setup }: { setup: Setup }) {
  const { question, saving, begun, readOnly } = setup
  const { draft, item, problems, patch, setMode } = question
  const seat = useId()
  // whether nobody files under it at all is settled with what was filed under it
  const settled = item !== null && item.status !== 'draft'
  /** what is wrong here is said at once; what is only missing, once a save was tried without it */
  const said = (...codes: readonly string[]) => {
    const found = problems.find((one) => codes.includes(one.code))
    return found !== undefined && (found.tone === 'error' || saving.attempted) ? found : undefined
  }
  const unnamed = said('title-required')
  const doors = problems.find(({ block }) => block === 'channels')
  const mode = said('mode-frozen', 'mode-unavailable')

  // A question that was just started is named before anything else. A finger
  // is left alone: a field in focus brings the keyboard.
  const name = useRef<HTMLTextAreaElement>(null)
  const nameFirst = useFinePointer() && begun && !readOnly
  useEffect(() => {
    if (nameFirst && name.current?.value === '') name.current.focus({ preventScroll: true })
  }, [nameFirst])

  return (
    <PageRoom measured>
      <label data-enters="" {...stylex.props(styles.field)}>
        <span {...stylex.props(styles.label)}>{m.setup_name()}</span>
        <span {...stylex.props(styles.line, unnamed !== undefined && styles.missing)}>
          <Written
            ref={name}
            single
            data-testid="setup-title"
            value={draft.title}
            maxLength={TITLE_MOST}
            aria-invalid={unnamed !== undefined || undefined}
            placeholder={m.items_titlePlaceholder()}
            onChange={(title) => patch({ title })}
            xstyle={styles.name}
          />
        </span>
      </label>
      <label data-enters="" {...stylex.props(styles.field)}>
        <span {...stylex.props(styles.label)}>{m.setup_describe()}</span>
        <span {...stylex.props(styles.line)}>
          <Written
            data-testid="setup-describe"
            value={draft.description}
            maxLength={2000}
            placeholder={m.setup_describeHint()}
            onChange={(description) => patch({ description })}
            xstyle={styles.says}
          />
        </span>
      </label>
      <section {...stylex.props(styles.part)}>
        <h2 id={`${seat}-mode`} data-enters="" {...stylex.props(styles.heading)}>
          {m.items_mode()}
          {mode !== undefined ? (
            <span {...stylex.props(styles.owes)}>{problemWords(mode)}</span>
          ) : (
            settled &&
            !readOnly && <span {...stylex.props(styles.note)}>{m.setup_modeSettled()}</span>
          )}
        </h2>
        <div
          role="radiogroup"
          aria-labelledby={`${seat}-mode`}
          data-testid="setup-mode"
          data-mode={draft.mode}
          {...stylex.props(styles.modes)}
        >
          {MODES.map(({ mode: one, name: called, says, steps }) => (
            <PickCard
              key={one}
              type="radio"
              group={`${seat}-mode`}
              value={one}
              chosen={draft.mode === one}
              disabled={settled && (one === 'automatic') !== (draft.mode === 'automatic')}
              picture={<Steps steps={steps} chosen={draft.mode === one} />}
              name={called()}
              says={says()}
              onPick={() => setMode(one)}
            />
          ))}
        </div>
      </section>
      {draft.mode !== 'automatic' && (
        <section {...stylex.props(styles.part)}>
          <h2 id={`${seat}-doors`} data-enters="" {...stylex.props(styles.heading)}>
            {m.items_channels()}
            <span {...stylex.props(styles.note)}>{m.setup_severalMay()}</span>
            {doors !== undefined && (
              <span data-testid="setup-doors-owe" {...stylex.props(styles.owes)}>
                {doors.code === 'channels-required' ? m.setup_doorsOwe() : problemWords(doors)}
              </span>
            )}
          </h2>
          <div
            role="group"
            aria-labelledby={`${seat}-doors`}
            data-testid="setup-doors"
            {...stylex.props(styles.doors)}
          >
            {DOORS.map(({ door, icon: Icon, name: called, says }) => (
              <PickCard
                key={door}
                type="checkbox"
                group={`${seat}-doors`}
                value={door}
                chosen={draft[door]}
                picture={
                  <span {...stylex.props(styles.seat, draft[door] && styles.seatOn)}>
                    <Icon {...stylex.props(styles.glyph)} />
                  </span>
                }
                name={called()}
                says={says()}
                onPick={(chosen) => patch({ [door]: chosen })}
              />
            ))}
          </div>
        </section>
      )}
    </PageRoom>
  )
}
