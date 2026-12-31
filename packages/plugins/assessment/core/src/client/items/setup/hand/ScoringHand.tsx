import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FolioRise, RiseLine } from '@qualy/ui/folio'
import { Stepper } from '@qualy/ui/stepper'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { MAX_ENTRIES_PER_ITEM } from '../../../../api/limits.ts'
import type { Draft } from '../../editor/draft/shape.ts'
import { problemWords } from '../../editor/words.ts'
import { groupNameOf } from '../../paper/words.ts'
import { ceilingOf } from '../scoring/ceiling.ts'
import { foldingNames, useCounts } from '../scoring/use-counts.ts'
import { groupLines, mostWords } from '../scoring/group-lines.ts'
import { useCalculatorSeat } from '../scoring/use-calculator-seat.tsx'
import type { Setup } from '../setup.ts'
import { HandChoices, HandPart } from './parts.tsx'
import * as m from '#messages'

// How a claim is turned into points, in the hand: the way of scoring chosen
// out of a few lines, and where the points go set on lines under that.

const styles = stylex.create({
  page: { paddingBlockEnd: 30 },
  steps: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBlock: '14px 4px',
    fontSize: 16,
    fontWeight: 500,
  },
  due: { color: tokens.warningForeground },
})

type Opened = 'group' | 'most' | 'folding'

const FOLDING_SAYS: Readonly<Record<Draft['folding'], () => string>> = {
  sum: m.setup_foldingSumSays,
  max: m.setup_foldingMaxSays,
  'top-n': m.setup_foldingTopSays,
}

export function ScoringHand({ setup }: { setup: Setup }) {
  const { question, work, saving } = setup
  const { draft, calculators, chosenCalculator, problems, onCalculatorSelect, patch } = question
  const editor = useCalculatorSeat(setup, HandPart)
  const counts = useCounts(setup)
  const [opened, setOpened] = useState<Opened | null>(null)
  const shown = useLingering(opened)
  const shut = () => setOpened(null)
  const unread = draft.scoring.method === 'unsupported'
  const group = work.tree.groupOf(draft.scoreGroupId)
  const lost = problems.find(({ block }) => block === 'group')
  const wrong = problems.find(({ block }) => block === 'counts')
  const ceiling = ceilingOf(draft, group)
  const groupWords =
    group === undefined ? (
      <span
        {...stylex.props(
          lost !== undefined && (lost.tone === 'error' || saving.attempted) && styles.due,
        )}
      >
        {m.setup_choose()}
      </span>
    ) : group.parentGroupId === null ? (
      m.items_groupWhole()
    ) : (
      groupNameOf(group.name)
    )
  /** the groups a group lies in, for one that lies in any but the total */
  const within = (id: string | null): string | undefined => {
    const names: string[] = []
    let at = work.tree.groupOf(id ?? '')
    while (at !== undefined && at.parentGroupId !== null) {
      names.unshift(groupNameOf(at.name))
      at = work.tree.groupOf(at.parentGroupId)
    }
    return names.length === 0 ? undefined : names.join(' / ')
  }
  const steps = { lessLabel: m.setup_fewer(), moreLabel: m.setup_more(), min: 1, framed: true }
  return (
    <div data-testid="scoring-hand" {...stylex.props(styles.page)}>
      <HandPart
        name={m.items_scoringMethod()}
        owes={unread ? m.items_scoringUnreadable() : undefined}
      >
        <HandChoices
          label={m.items_scoringMethod()}
          value={unread ? '' : chosenCalculator.ref}
          choices={calculators.map(({ ref, label, says }) => ({
            value: ref,
            name: label,
            says: says ?? undefined,
          }))}
          onPick={(ref) => !unread && onCalculatorSelect(ref)}
        />
      </HandPart>
      {!unread && editor}
      <HandPart name={m.setup_countsInto()} owes={wrong && problemWords(wrong)}>
        <RiseLine
          id="group"
          name={m.items_fieldGroup()}
          figure={groupWords}
          onPick={() => setOpened('group')}
        />
        {draft.mode !== 'automatic' && (
          <>
            <RiseLine
              id="most"
              name={m.items_fieldMax()}
              figure={
                counts.limited ? m.setup_countMost({ count: counts.most }) : m.items_maxEntriesAny()
              }
              onPick={() => setOpened('most')}
            />
            <RiseLine
              id="folding"
              name={m.setup_folding()}
              figure={
                counts.folding === 'top-n'
                  ? m.items_foldingTopNOf({ count: counts.top })
                  : foldingNames().find(({ value }) => value === counts.folding)?.name
              }
              onPick={() => setOpened('folding')}
            />
            {ceiling !== null && (
              <RiseLine
                id="ceiling"
                name={m.setup_ceiling()}
                figure={m.paper_points({ amount: ceiling.most })}
              />
            )}
          </>
        )}
      </HandPart>
      {shown !== null && (
        <FolioRise
          short
          open={opened !== null}
          title={
            shown === 'group'
              ? m.items_fieldGroup()
              : shown === 'most'
                ? m.items_fieldMax()
                : m.setup_folding()
          }
          onClose={shut}
        >
          {shown === 'group' ? (
            <HandChoices
              label={m.items_fieldGroup()}
              value={draft.scoreGroupId}
              choices={groupLines(work.tree).map(({ group: one, name }) => ({
                value: one.id,
                name,
                says: within(one.parentGroupId),
                end: mostWords(one),
              }))}
              onPick={(scoreGroupId) => {
                patch({ scoreGroupId })
                shut()
              }}
            />
          ) : shown === 'most' ? (
            <>
              <HandChoices
                label={m.items_fieldMax()}
                value={counts.limited ? 'some' : 'any'}
                choices={[
                  { value: 'some', name: m.setup_countSome() },
                  { value: 'any', name: m.items_maxEntriesAny() },
                ]}
                onPick={(next) => counts.setLimited(next === 'some')}
              />
              {counts.limited && (
                <div {...stylex.props(styles.steps)}>
                  {m.setup_countLabel()}
                  <Stepper
                    {...steps}
                    label={m.setup_countLabel()}
                    unit={m.setup_claimUnit()}
                    value={counts.most}
                    max={MAX_ENTRIES_PER_ITEM}
                    onChange={counts.setMost}
                  />
                </div>
              )}
            </>
          ) : (
            <>
              <HandChoices
                label={m.setup_folding()}
                value={counts.folding}
                choices={foldingNames().map(({ value, name }) => ({
                  value,
                  name,
                  says: FOLDING_SAYS[value](),
                }))}
                onPick={counts.setFolding}
              />
              {counts.folding === 'top-n' && (
                <div {...stylex.props(styles.steps)}>
                  {m.setup_foldingTopLabel()}
                  <Stepper
                    {...steps}
                    label={m.setup_foldingTopLabel()}
                    unit={m.setup_claimUnit()}
                    value={counts.top}
                    max={MAX_ENTRIES_PER_ITEM}
                    onChange={counts.setTop}
                  />
                </div>
              )}
            </>
          )}
        </FolioRise>
      )}
    </div>
  )
}
