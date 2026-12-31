import * as stylex from '@stylexjs/stylex'
import { Stepper } from '@qualy/ui/stepper'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { MAX_ENTRIES_PER_ITEM } from '../../../../api/limits.ts'
import type { Draft } from '../../editor/draft/shape.ts'
import { problemWords } from '../../editor/words.ts'
import { SetupCard, SetupSection } from '../SetupSection.tsx'
import type { Setup } from '../setup.ts'
import { ceilingOf } from './ceiling.ts'
import { foldingNames, useCounts } from './use-counts.ts'
import * as m from '#messages'

// How often somebody may file under the question, how several claims add up,
// and what that comes to at the most.

const styles = stylex.create({
  line: {
    display: 'flex',
    minHeight: 66,
    boxSizing: 'border-box',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    rowGap: 8,
    paddingBlock: 10,
    paddingInline: 22,
    borderBlockStartWidth: { default: 1, ':first-child': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  name: { width: 92, flexShrink: 0, fontWeight: 500 },
  most: { fontSize: 16, fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  how: { fontSize: 13.5, color: tokens.mutedForeground },
})

export function CountsPart({ setup }: { setup: Setup }) {
  const { question, work, readOnly } = setup
  const { draft, problems } = question
  const counts = useCounts(setup)
  const wrong = problems.find(({ block }) => block === 'counts')
  const ceiling = ceilingOf(draft, work.tree.groupOf(draft.scoreGroupId))
  const steps = { lessLabel: m.setup_fewer(), moreLabel: m.setup_more(), disabled: readOnly }
  return (
    <SetupSection name={m.setup_counts()} owes={wrong && problemWords(wrong)}>
      <SetupCard>
        <div {...stylex.props(styles.line)}>
          <span {...stylex.props(styles.name)}>{m.items_fieldMax()}</span>
          <ToggleGroup
            aria-label={m.items_fieldMax()}
            shape="field"
            value={counts.limited ? 'some' : 'any'}
            onValueChange={(next) => next !== '' && counts.setLimited(next === 'some')}
          >
            <ToggleGroupItem value="some">{m.setup_countSome()}</ToggleGroupItem>
            <ToggleGroupItem value="any">{m.items_maxEntriesAny()}</ToggleGroupItem>
          </ToggleGroup>
          {counts.limited && (
            <Stepper
              {...steps}
              label={m.setup_countLabel()}
              unit={m.setup_claimUnit()}
              value={counts.most}
              min={1}
              max={MAX_ENTRIES_PER_ITEM}
              onChange={counts.setMost}
            />
          )}
        </div>
        <div {...stylex.props(styles.line)}>
          <span {...stylex.props(styles.name)}>{m.setup_folding()}</span>
          <ToggleGroup
            aria-label={m.setup_folding()}
            shape="field"
            value={counts.folding}
            onValueChange={(next) => next !== '' && counts.setFolding(next as Draft['folding'])}
          >
            {foldingNames().map(({ value, name }) => (
              <ToggleGroupItem key={value} value={value}>
                {name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {counts.folding === 'top-n' && (
            <Stepper
              {...steps}
              label={m.setup_foldingTopLabel()}
              unit={m.setup_claimUnit()}
              value={counts.top}
              min={1}
              max={MAX_ENTRIES_PER_ITEM}
              onChange={counts.setTop}
            />
          )}
        </div>
        {ceiling !== null && (
          <div data-testid="setup-ceiling" {...stylex.props(styles.line)}>
            <span {...stylex.props(styles.name)}>{m.setup_ceiling()}</span>
            <span {...stylex.props(styles.most)}>{m.paper_points({ amount: ceiling.most })}</span>
            <span {...stylex.props(styles.how)}>{ceiling.how}</span>
          </div>
        )}
      </SetupCard>
    </SetupSection>
  )
}
