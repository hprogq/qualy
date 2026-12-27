import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { displayTitle, inputOrder } from '@qualy/value-schema'
import { useList, useLocale } from '@qualy/web-i18n'
import type { ListedFormula } from '../../api.ts'
import { useShortWhen } from '../library/library-styles.ts'
import { StandingTag } from './standing.tsx'
import * as m from '#messages'

// All of one's formulas side by side: what each works out, what it has to be
// told, where it is at work, what was last published of it and when it was
// last touched. What there is no room for goes first where it matters least.

const FEWER = '@container folio (max-width: 1179.98px)'
const LEAST = '@container folio (max-width: 919.98px)'

const styles = stylex.create({
  table: {
    width: '100%',
    borderCollapse: 'separate',
    borderSpacing: 0,
    tableLayout: 'fixed',
    fontSize: 14,
    lineHeight: '22px',
  },
  head: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 1,
    boxSizing: 'border-box',
    height: 38,
    paddingBlock: 0,
    paddingInline: 12,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
    backgroundColor: tokens.surfaceInset,
    fontSize: 13,
    fontWeight: 500,
    textAlign: 'start',
    whiteSpace: 'nowrap',
  },
  first: { paddingInlineStart: 28 },
  // the ground of the head comes in over the margin: at the edge it is the
  // sheet's own, which the open line of the contents goes over into there
  headFirst: {
    backgroundImage: `linear-gradient(to right, ${tokens.surface}, transparent 28px)`,
  },
  last: { paddingInlineEnd: 28 },
  parameters: { width: 212, display: { default: 'table-cell', [FEWER]: 'none' } },
  uses: { width: 178, display: { default: 'table-cell', [LEAST]: 'none' } },
  version: { width: 156 },
  when: { width: 160 },
  row: {
    cursor: 'pointer',
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceInset },
  },
  cell: {
    boxSizing: 'border-box',
    height: 44,
    paddingBlock: 0,
    paddingInline: 12,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  named: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 12 },
  name: {
    flexShrink: 0,
    maxWidth: '62%',
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    font: 'inherit',
    fontWeight: 600,
    color: 'inherit',
    textAlign: 'start',
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  about: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  few: { display: 'flex', minWidth: 0, gap: 10 },
  count: { minWidth: 17, flexShrink: 0, textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
  quiet: { color: tokens.mutedForeground },
})

export function FormulaTable({
  formulas,
  onOpen,
}: {
  readonly formulas: readonly ListedFormula[]
  readonly onOpen: (formula: string) => void
}) {
  const locale = useLocale()
  const list = useList()
  const when = useShortWhen()
  return (
    <table data-testid="formula-list" {...stylex.props(styles.table)}>
      <thead>
        <tr>
          <th scope="col" {...stylex.props(styles.head, styles.first, styles.headFirst)}>
            {m.binding_colFormula()}
          </th>
          <th scope="col" {...stylex.props(styles.head, styles.parameters)}>
            {m.parameters_label()}
          </th>
          <th scope="col" {...stylex.props(styles.head, styles.uses)}>
            {m.uses_title()}
          </th>
          <th scope="col" {...stylex.props(styles.head, styles.version)}>
            {m.list_latestColumn()}
          </th>
          <th scope="col" {...stylex.props(styles.head, styles.when, styles.last)}>
            {m.list_updatedColumn()}
          </th>
        </tr>
      </thead>
      <tbody>
        {formulas.map((formula) => {
          const names = inputOrder(formula.parameters).map((name) =>
            displayTitle(formula.parameters.properties[name]!, name, locale),
          )
          const { count, names: used } = formula.uses
          return (
            <tr
              key={formula.id}
              data-testid="formula-row"
              data-status={formula.status}
              data-published={formula.latestVersionNo ?? undefined}
              onClick={(event) => {
                // the name is a key of its own; a press on it is already on its way
                if ((event.target as HTMLElement).closest('button') === null) onOpen(formula.id)
              }}
              {...stylex.props(styles.row)}
            >
              <td {...stylex.props(styles.cell, styles.first)}>
                <span {...stylex.props(styles.named)}>
                  <button
                    type="button"
                    title={formula.name}
                    onClick={() => onOpen(formula.id)}
                    {...stylex.props(styles.name)}
                  >
                    {formula.name}
                  </button>
                  <StandingTag formula={formula} />
                  <span title={formula.description ?? undefined} {...stylex.props(styles.about)}>
                    {formula.description}
                  </span>
                </span>
              </td>
              <td title={list(names)} {...stylex.props(styles.cell, styles.parameters)}>
                <span {...stylex.props(styles.few)}>
                  <span {...stylex.props(styles.count)}>{names.length}</span>
                  <span {...stylex.props(styles.about)}>
                    {names.length === 0 ? m.list_noParameters() : list(names)}
                  </span>
                </span>
              </td>
              <td title={list(used)} {...stylex.props(styles.cell, styles.uses)}>
                {used.length > 0 ? list(used) : count > 0 ? m.release_usedBy({ count }) : null}
              </td>
              <td
                title={formula.latestReleaseName ?? undefined}
                {...stylex.props(styles.cell, styles.version)}
              >
                {formula.latestReleaseName}
              </td>
              <td {...stylex.props(styles.cell, styles.when, styles.last)}>
                {when(formula.updatedAt, locale)}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
