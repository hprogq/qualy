import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { SUMMARY_FIELDS_MOST } from '../../../../entry/summary.ts'
import type { Question } from '../../editor/use-question.ts'
import { problemWords } from '../../editor/words.ts'
import { SmallKey } from './forms/parts.tsx'
import { shownFields } from './shown-fields.ts'
import * as m from '#messages'

// Which fields a list tells one claim from another by: those somebody chose,
// in the order they were chosen in, or else the first few that can.

const styles = stylex.create({
  panel: { padding: { default: 16, [breakpoints.phone]: 0 } },
  says: {
    margin: 0,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: { default: '20px', [breakpoints.phone]: '21px' },
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  list: { margin: 0, marginBlock: '8px 4px', marginInline: -8, padding: 0, listStyle: 'none' },
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: { default: 38, [breakpoints.phone]: 48 },
    alignItems: 'center',
    gap: 11,
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: 9,
    fontFamily: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    textAlign: 'start',
    color: { default: tokens.foreground, ':disabled': tokens.mutedForeground },
    backgroundColor: { default: 'transparent', ':hover:not(:disabled)': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  place: {
    display: 'grid',
    width: 20,
    height: 20,
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 6,
    fontSize: 12,
    fontWeight: 600,
    boxShadow: `inset 0 0 0 1.5px color-mix(in oklab, ${tokens.foreground} 20%, transparent)`,
  },
  placeOn: { color: tokens.background, backgroundColor: tokens.foreground, boxShadow: 'none' },
  name: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  wrong: { marginBlockStart: 6, color: tokens.danger },
  reset: { marginInlineStart: -8 },
})

export function ShownChoice({ question }: { question: Question }) {
  const { draft, problems, patch } = question
  const { able, chosen, shown } = shownFields(draft)
  const ids = shown.map(({ id }) => id)
  const wrong = problems.find(({ block }) => block === 'summary')
  return (
    <div data-testid="shown-fields" {...stylex.props(styles.panel)}>
      <p {...stylex.props(styles.says)}>{m.setup_shownSays({ count: SUMMARY_FIELDS_MOST })}</p>
      <ul {...stylex.props(styles.list)}>
        {able.map(({ id, label }) => {
          const at = ids.indexOf(id)
          const on = at !== -1
          return (
            <li key={id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                data-field={id}
                // the last of them stays: a list has to call a claim something
                disabled={on ? ids.length === 1 : ids.length >= SUMMARY_FIELDS_MOST}
                onClick={() =>
                  patch({
                    summaryFieldIds: on ? ids.filter((one) => one !== id) : [...ids, id],
                  })
                }
                {...stylex.props(styles.line)}
              >
                <span aria-hidden {...stylex.props(styles.place, on && styles.placeOn)}>
                  {on ? at + 1 : ''}
                </span>
                <span {...stylex.props(styles.name)}>{label.trim() || m.items_fieldUnnamed()}</span>
              </button>
            </li>
          )
        })}
      </ul>
      {wrong !== undefined && (
        <p role="alert" {...stylex.props(styles.says, styles.wrong)}>
          {problemWords(wrong)}
        </p>
      )}
      {chosen && (
        <span {...stylex.props(styles.reset)}>
          <SmallKey onClick={() => patch({ summaryFieldIds: [] })}>
            {m.items_restoreDefault()}
          </SmallKey>
        </span>
      )}
    </div>
  )
}
