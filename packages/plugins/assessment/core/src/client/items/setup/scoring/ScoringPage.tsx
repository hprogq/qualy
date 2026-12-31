import { useId } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { FIXED_REF } from '../../../../scoring/configuration.ts'
import { trimAmount } from '../../../entry/model.ts'
import { problemWords } from '../../editor/words.ts'
import { PageRoom } from '../PageRoom.tsx'
import { PickCard } from '../PickCard.tsx'
import type { Setup } from '../setup.ts'
import { SetupSection } from '../SetupSection.tsx'
import { setupPage } from '../shape.stylex.ts'
import { CountsPart } from './CountsPart.tsx'
import { GroupPart } from './GroupPart.tsx'
import { MethodPicture } from './pictures.tsx'
import { useCalculatorSeat } from './use-calculator-seat.tsx'
import * as m from '#messages'

// How a claim to a question is turned into points, how many of them count,
// and which group of the round they are added to.

const styles = stylex.create({
  split: {
    display: { default: 'grid', [setupPage.narrow]: 'block' },
    boxSizing: 'border-box',
    maxWidth: 1290,
    gridTemplateColumns: 'minmax(0, 1fr) 324px',
    columnGap: { default: 60, [setupPage.middling]: 32 },
    marginInline: 'auto',
    paddingBlock: { default: '34px 56px', [breakpoints.phone]: '20px 40px' },
    paddingInline: {
      default: 48,
      [setupPage.middling]: 28,
      [setupPage.narrow]: 28,
      [breakpoints.phone]: layout.pageGutter,
    },
  },
  main: { minWidth: 0 },
  // three stand beside one another, and more than that go on under them
  methods: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(auto-fill, minmax(max(190px, 30%), 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    gap: { default: 12, [setupPage.middling]: 10, [setupPage.narrow]: 10, [breakpoints.phone]: 0 },
  },
})

export function ScoringPage({ setup }: { setup: Setup }) {
  const { question, work, saving } = setup
  const { draft, calculators, chosenCalculator, problems, onCalculatorSelect, patch } = question
  const seat = useId()
  const editor = useCalculatorSeat(setup)
  const group = problems.find(({ block }) => block === 'group')
  const groupOwes =
    group !== undefined && (group.tone === 'error' || saving.attempted)
      ? problemWords(group)
      : undefined
  const unread = draft.scoring.method === 'unsupported'
  const amount = draft.fixedValue.trim()
  return (
    <PageRoom>
      <div {...stylex.props(styles.split)}>
        <div {...stylex.props(styles.main)}>
          <div
            role="radiogroup"
            aria-label={m.items_scoringMethod()}
            data-testid="setup-method"
            data-method={chosenCalculator.ref}
            {...stylex.props(styles.methods)}
          >
            {calculators.map(({ ref, label, says, picture }) => (
              <PickCard
                key={ref}
                type="radio"
                group={`${seat}-method`}
                value={ref}
                chosen={!unread && ref === chosenCalculator.ref}
                disabled={unread}
                picture={
                  <MethodPicture
                    of={picture}
                    chosen={!unread && ref === chosenCalculator.ref}
                    amount={
                      ref === FIXED_REF && ref === chosenCalculator.ref && amount !== ''
                        ? trimAmount(amount)
                        : '3'
                    }
                    unit={m.items_fixedValueUnit()}
                  />
                }
                name={label}
                says={says ?? ''}
                onPick={() => onCalculatorSelect(ref)}
              />
            ))}
          </div>
          {unread ? (
            <SetupSection name={m.items_scoringMethod()} owes={m.items_scoringUnreadable()}>
              {null}
            </SetupSection>
          ) : (
            <>
              {editor}
              {draft.mode !== 'automatic' && <CountsPart setup={setup} />}
            </>
          )}
        </div>
        <GroupPart
          tree={work.tree}
          value={draft.scoreGroupId}
          owes={groupOwes}
          onPick={(scoreGroupId) => patch({ scoreGroupId })}
        />
      </div>
    </PageRoom>
  )
}
