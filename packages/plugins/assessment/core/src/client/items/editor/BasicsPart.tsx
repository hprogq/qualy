import { useId, type Ref } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Checkbox } from '@qualy/ui/checkbox'
import { Input } from '@qualy/ui/input'
import { Textarea } from '@qualy/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import type { Message } from '@qualy/i18n-contract'

import { BASIS_MOST } from '../../../api/limits.ts'
import { Choice } from '../Choice.tsx'
import type { GroupChoice } from '../structure.ts'
import { FormCard, FormPart, Setting } from './Rows.tsx'
import { TITLE_MOST } from './draft/reading.ts'
import type { Draft, Mode } from './draft/shape.ts'
import type { EditorProblem } from './draft/problem.ts'
import { problemWords } from './words.ts'
import * as m from '#messages'

// What the question is called, where it counts, how its records come to be,
// and what its readers are told about it.
//
// How it is handled decides which parts of the form below exist at all, so
// it is a choice made in the open, with one line saying what the present
// choice means. The clause it scores by sits with the instructions because
// both are read by the people who file and review, and neither is read by
// the arithmetic.

const styles = stylex.create({
  control: { width: '100%', height: 34 },
  // as tall as what is written in it, from two lines up to a paragraph; a
  // browser that cannot size a box to its words gives it a scrollbar
  words: {
    fieldSizing: 'content',
    minHeight: 58,
    maxHeight: 280,
    paddingBlock: 7,
    lineHeight: 1.55,
    resize: 'vertical',
  },
  segments: { alignSelf: 'flex-start', maxWidth: '100%' },
  hintLine: { display: 'block' },
  boxes: { display: 'flex', flexWrap: 'wrap', columnGap: 20, rowGap: 2 },
  box: {
    display: 'inline-flex',
    minHeight: 34,
    alignItems: 'center',
    gap: 8,
    fontSize: 13,
    cursor: 'pointer',
  },
})

const MODES: readonly (readonly [Mode, Message, Message])[] = [
  ['review', m.items_modeReview, m.items_modeReviewHint],
  ['direct', m.items_modeDirect, m.items_modeDirectHint],
  ['automatic', m.items_modeAutomatic, m.items_modeAutomaticHint],
]

export function BasicsPart({
  draft,
  groups,
  automaticLocked,
  problems,
  attempted,
  nameRef,
  onPatch,
  onMode,
}: {
  draft: Draft
  /** every place a question may count in, by the path to it */
  groups: readonly GroupChoice[]
  /** what stands between the form and a save, the server's word included */
  problems: readonly EditorProblem[]
  /** a save was tried: what is merely missing is now said as well */
  attempted: boolean
  /**
   * Whether automatic scoring may still be switched on or off: only while
   * the question is unpublished. A published question's kind is settled
   * under the records already filed against it.
   */
  automaticLocked: boolean
  /** the name's own box */
  nameRef?: Ref<HTMLInputElement>
  onPatch: (next: Partial<Draft>) => void
  /** a mode chosen; the editor decides whether a migration has to be asked first */
  onMode: (next: Mode) => void
}) {
  const seat = useId()
  // a thing that is wrong is said at once; a thing that is only missing is
  // said once somebody has tried to save without it
  const said = (...codes: readonly string[]) => {
    const found = problems.find((one) => codes.includes(one.code))
    return found !== undefined && (found.tone === 'error' || attempted)
      ? problemWords(found)
      : undefined
  }
  const titleProblem = said('title-required')
  const groupProblem = said('group-required', 'group-gone')
  const channelsProblem = said('channels-required', 'channels-frozen')
  const modeHint = MODES.find(([mode]) => mode === draft.mode)?.[2]()
  const appealable = draft.stages.some((one) => one.chain === 'escalation')
  return (
    <FormPart title={m.items_tabBasics()} area="basics" block="basics" testId="item-basics">
      <FormCard>
        <Setting
          label={m.items_fieldTitle()}
          labelFor={`${seat}-title`}
          problem={titleProblem}
          problemTestId="basics-problem"
        >
          <Input
            id={`${seat}-title`}
            ref={nameRef}
            wrapperXstyle={styles.control}
            value={draft.title}
            maxLength={TITLE_MOST}
            required
            autofill={false}
            aria-invalid={titleProblem !== undefined || undefined}
            placeholder={m.items_titlePlaceholder()}
            onChange={(event) => onPatch({ title: event.target.value })}
          />
        </Setting>
        <Setting
          label={m.items_fieldGroup()}
          labelFor={`${seat}-group`}
          problem={groupProblem}
          problemTestId="basics-problem"
        >
          <Choice
            id={`${seat}-group`}
            xstyle={styles.control}
            value={draft.scoreGroupId}
            placeholder={m.items_groupPick()}
            invalid={groupProblem !== undefined}
            options={groups.map((group) => ({ value: group.id, label: group.label }))}
            onChange={(next) => onPatch({ scoreGroupId: next })}
          />
        </Setting>
        <Setting
          label={m.items_mode()}
          block="mode"
          testId="item-mode"
          problem={said('mode-frozen', 'mode-unavailable')}
          problemTestId="mode-problem"
          hint={
            <>
              <span {...stylex.props(styles.hintLine)}>{modeHint}</span>
              {/* where nothing is reviewed there is no route to appeal
                  along either: said here, before a conclusion is reached,
                  not when somebody looks for the button */}
              {draft.mode === 'direct' && draft.participant && !appealable && (
                <span {...stylex.props(styles.hintLine)} data-testid="no-appeal-route">
                  {m.items_noAppealRoute()}
                </span>
              )}
              {/* the locked choices are greyed, and a greyed one with no
                  reason is a dead end */}
              {automaticLocked && (
                <span {...stylex.props(styles.hintLine)} data-testid="mode-locked">
                  {m.items_modeLocked()}
                </span>
              )}
            </>
          }
        >
          <ToggleGroup
            aria-label={m.items_mode()}
            value={draft.mode}
            onValueChange={(next) => onMode(next as Mode)}
            xstyle={styles.segments}
          >
            {MODES.map(([mode, name]) => (
              <ToggleGroupItem
                key={mode}
                value={mode}
                // the automatic choice, and the way out of it, lock together:
                // a published question is one kind of thing for good
                disabled={
                  automaticLocked && (mode === 'automatic') !== (draft.mode === 'automatic')
                }
              >
                {name()}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Setting>
        {draft.mode !== 'automatic' && (
          <Setting
            label={m.items_channels()}
            labelId={`${seat}-channels`}
            block="channels"
            problem={channelsProblem}
            problemTestId="channels-problem"
            hint={
              draft.administrative
                ? draft.participant
                  ? m.items_channelsBothHint()
                  : m.items_channelAdministrativeHint()
                : undefined
            }
          >
            <div role="group" aria-labelledby={`${seat}-channels`} {...stylex.props(styles.boxes)}>
              <label {...stylex.props(styles.box)}>
                <Checkbox
                  checked={draft.participant}
                  aria-invalid={channelsProblem !== undefined || undefined}
                  onCheckedChange={(participant) => onPatch({ participant })}
                />
                {m.items_channelParticipant()}
              </label>
              <label {...stylex.props(styles.box)}>
                <Checkbox
                  checked={draft.administrative}
                  onCheckedChange={(administrative) => onPatch({ administrative })}
                />
                {m.items_channelAdministrative()}
              </label>
            </div>
          </Setting>
        )}
        <Setting label={m.items_fieldDescription()} labelFor={`${seat}-description`}>
          <Textarea
            id={`${seat}-description`}
            className={stylex.props(styles.words).className}
            maxLength={2000}
            value={draft.description}
            placeholder={m.items_descriptionHint()}
            onChange={(event) => onPatch({ description: event.target.value })}
          />
        </Setting>
        <Setting label={m.items_basis()} labelFor={`${seat}-basis`}>
          <Textarea
            id={`${seat}-basis`}
            className={stylex.props(styles.words).className}
            maxLength={BASIS_MOST}
            value={draft.basis}
            placeholder={m.items_basisHint()}
            onChange={(event) => onPatch({ basis: event.target.value })}
          />
        </Setting>
      </FormCard>
    </FormPart>
  )
}
