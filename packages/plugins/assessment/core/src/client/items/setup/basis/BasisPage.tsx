import { useCallback, useId, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { Written } from '@qualy/ui/written'
import { UiSlot } from '@qualy/web-runtime'
import { BASIS_MOST } from '../../../../api/limits.ts'
import { type QuestionBasisPart, questionBasisSlot } from '../../../../surfaces.ts'
import type { Setup } from '../setup.ts'
import { setupPage } from '../shape.stylex.ts'
import { useBasisContext } from './use-basis-context.ts'
import * as m from '#messages'

// What a question is judged by, set like a document: the rule in its own
// words, and what else everybody it is for may read of it, one part under
// another; and beside it, set back, what only its reviewers go by. Whatever
// is not the rule is another plugin's to draw.

const styles = stylex.create({
  page: {
    boxSizing: 'border-box',
    containerType: 'inline-size',
    containerName: setupPage.name,
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: { default: 1, [breakpoints.phone]: 0 },
    flexBasis: { default: '0%', [breakpoints.phone]: 'auto' },
    flexDirection: 'column',
  },
  // where one of the two is read at a time
  which: {
    display: { default: 'none', [setupPage.narrow]: 'flex' },
    position: { default: 'static', [breakpoints.phone]: 'sticky' },
    insetBlockStart: 0,
    zIndex: { default: 'auto', [breakpoints.phone]: 3 },
    flexShrink: 0,
    paddingBlock: { default: 12, [breakpoints.phone]: '10px 6px' },
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: { default: 1, [breakpoints.phone]: 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    backgroundColor: { default: 'transparent', [breakpoints.phone]: tokens.background },
  },
  whichSeat: { width: '100%', maxWidth: 460 },
  count: {
    marginInlineStart: 6,
    fontWeight: 400,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  halves: {
    display: 'grid',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: { default: 1, [breakpoints.phone]: 0 },
    flexBasis: { default: '0%', [breakpoints.phone]: 'auto' },
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) 488px',
      [setupPage.notesClose]: 'minmax(0, 1fr) 400px',
      [setupPage.narrow]: 'minmax(0, 1fr)',
    },
    gridTemplateRows: 'minmax(0, 1fr)',
  },
  // nobody else keeps anything a question is judged by
  alone: { gridTemplateColumns: 'minmax(0, 1fr)' },
  scroll: {
    minWidth: 0,
    minHeight: 0,
    overflowY: { default: 'auto', [breakpoints.phone]: 'visible' },
    overscrollBehaviorY: { default: 'contain', [breakpoints.phone]: 'auto' },
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  notes: {
    borderInlineStartWidth: { default: 1, [setupPage.narrow]: 0 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    backgroundColor: { default: tokens.background, [breakpoints.phone]: tokens.surface },
    ':empty': { display: 'none' },
  },
  away: { display: { default: 'block', [setupPage.narrow]: 'none' } },
  part: {
    display: 'grid',
    gridTemplateColumns: {
      default: '168px minmax(0, 1fr)',
      [setupPage.notesClose]: '116px minmax(0, 1fr)',
      [setupPage.hand]: 'minmax(0, 1fr)',
    },
    paddingBlock: { default: '30px 26px', [breakpoints.phone]: '24px 6px' },
    paddingInline: {
      default: '28px 40px',
      [setupPage.notesClose]: 28,
      [breakpoints.phone]: layout.pageGutter,
    },
    borderBlockStartWidth: { default: 1, ':first-child': 0, [breakpoints.phone]: 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  name: {
    margin: 0,
    marginBlockEnd: { default: 0, [setupPage.hand]: 10, [breakpoints.phone]: 4 },
    fontSize: { default: 17, [breakpoints.phone]: 15 },
    lineHeight: { default: '28px', [breakpoints.phone]: '24px' },
    fontWeight: 600,
    letterSpacing: { default: '-0.008em', [breakpoints.phone]: 0 },
    color: { default: tokens.foreground, [breakpoints.phone]: tokens.mutedForeground },
  },
  note: {
    display: { default: 'block', [setupPage.hand]: 'inline' },
    marginInlineStart: { default: 0, [setupPage.hand]: 10 },
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    fontWeight: 400,
    letterSpacing: 0,
    color: tokens.mutedForeground,
  },
  body: { minWidth: 0, maxWidth: 780 },
  tools: { marginBlockStart: 6 },
  rule: {
    paddingBlockEnd: 12,
    fontSize: { default: 16, [breakpoints.phone]: 17 },
    lineHeight: '30px',
    color: tokens.foreground,
  },
  ruleSeat: {
    boxShadow: {
      default: 'none',
      ':hover': `inset 0 -1px 0 color-mix(in oklab, ${tokens.foreground} 30%, transparent)`,
      ':focus-within': `inset 0 -2px 0 ${tokens.foreground}`,
    },
    transitionProperty: 'box-shadow',
    transitionDuration: '150ms',
  },
  // where nothing is written yet, the line says where it is
  ruleBlank: {
    boxShadow: {
      default: `inset 0 -1px 0 ${tokens.border}`,
      ':hover': `inset 0 -1px 0 color-mix(in oklab, ${tokens.foreground} 30%, transparent)`,
      ':focus-within': `inset 0 -2px 0 ${tokens.foreground}`,
    },
  },
  ruleHeld: { boxShadow: 'none' },
})

/** a part of the document: its name in the margin, and what belongs to it */
function Part({ name, note, tools, children }: QuestionBasisPart) {
  const id = useId()
  return (
    <section aria-labelledby={id} data-enters="" {...stylex.props(styles.part)}>
      <h2 id={id} {...stylex.props(styles.name)}>
        {name}
        {note !== undefined && <span {...stylex.props(styles.note)}>{note}</span>}
        {tools !== undefined && <div {...stylex.props(styles.tools)}>{tools}</div>}
      </h2>
      <div {...stylex.props(styles.body)}>{children}</div>
    </section>
  )
}

type Face = 'document' | 'notes'

export function BasisPage({ setup, hand = false }: { setup: Setup; hand?: boolean }) {
  const { question, readOnly } = setup
  const { draft, patch, onPart } = question
  const [face, setFace] = useState<Face>('document')
  const { question: content, ...context } = useBasisContext(setup)
  const part = useCallback((one: QuestionBasisPart) => <Part key={one.name} {...one} />, [])
  const refused = useMemo(() => {
    const at: Record<string, string[]> = {}
    for (const { entity } of question.problems)
      if (entity?.kind === 'part') (at[entity.part] ??= []).push(entity.at)
    return at
  }, [question.problems])
  const desk = { readOnly, question: content, onPart, refused }
  const blank = draft.basis.trim() === ''
  return (
    <div data-testid="basis-page" {...stylex.props(styles.page)}>
      <div {...stylex.props(styles.which)}>
        <ToggleGroup
          aria-label={m.setup_basis()}
          fill
          shape="field"
          value={face}
          onValueChange={(next) => next !== '' && setFace(next as Face)}
          xstyle={styles.whichSeat}
        >
          <ToggleGroupItem value="document">{m.items_basis()}</ToggleGroupItem>
          <ToggleGroupItem value="notes">
            {m.setup_basisNotes()}
            <span {...stylex.props(styles.count)}>
              <UiSlot
                token={questionBasisSlot}
                context={{ ...context, shown: { kind: 'count', of: 'notes', none: null } }}
              />
            </span>
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div {...stylex.props(styles.halves)}>
        <div {...stylex.props(styles.scroll, face !== 'document' && styles.away)}>
          <Part name={m.items_basis()} note={m.setup_basisSeen()}>
            <div
              {...stylex.props(
                styles.ruleSeat,
                blank && styles.ruleBlank,
                readOnly && styles.ruleHeld,
              )}
            >
              <Written
                data-testid="basis-rule"
                aria-label={m.items_basis()}
                value={draft.basis}
                readOnly={readOnly}
                maxLength={BASIS_MOST}
                placeholder={readOnly ? m.setup_saysNoBasis() : m.setup_basisHint()}
                xstyle={styles.rule}
                onChange={(basis) => patch({ basis })}
              />
            </div>
          </Part>
          <UiSlot
            token={questionBasisSlot}
            context={{ ...context, shown: { kind: 'document', part, ...desk } }}
          />
        </div>
        <div {...stylex.props(styles.scroll, styles.notes, face !== 'notes' && styles.away)}>
          <UiSlot
            token={questionBasisSlot}
            context={{ ...context, shown: { kind: 'notes', sortable: hand, ...desk } }}
          />
        </div>
      </div>
    </div>
  )
}
