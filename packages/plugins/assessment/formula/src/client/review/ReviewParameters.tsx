import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { inputOrder } from '@qualy/value-schema'
import { ArrowRightIcon } from 'lucide-react'
import type { FormulaProposal } from '../../surfaces.ts'
import { ParametersTable } from '../parameters/ParametersTable.tsx'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import { parameterChanges } from './parameter-diff.ts'
import * as m from '#messages'

// What a proposal changes in what the formula is told, one parameter a line.

const styles = stylex.create({
  name: { display: 'flex', flexDirection: 'column', gap: 2 },
  key: {
    fontFamily: 'ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Consolas, monospace',
    fontSize: 11,
    color: tokens.mutedForeground,
  },
  kind: {
    display: 'inline-flex',
    alignItems: 'center',
    height: 18,
    paddingInline: 6,
    borderRadius: 4,
    fontSize: 11,
    whiteSpace: 'nowrap',
    backgroundColor: tokens.surfaceMuted,
    color: tokens.surfaceMutedForeground,
  },
  kindAdded: {
    backgroundColor: `color-mix(in oklab, ${tokens.success} 15%, transparent)`,
    color: tokens.successForeground,
  },
  kindRemoved: { backgroundColor: tokens.dangerSurface, color: tokens.danger },
  lines: { display: 'flex', flexDirection: 'column', gap: 3 },
  line: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 6,
    lineHeight: '18px',
  },
  label: { flexShrink: 0, color: tokens.mutedForeground },
  was: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  now: { fontWeight: 500, overflowWrap: 'anywhere' },
  arrow: { flexShrink: 0, alignSelf: 'center', color: tokens.mutedForeground },
})

const KIND = {
  added: m.review_parameterAdded,
  removed: m.review_parameterRemoved,
  changed: m.review_parameterChanged,
} as const

export function ReviewParameters({ base, formula }: Pick<FormulaProposal, 'base' | 'formula'>) {
  const locale = useLocale()
  // nothing to compare with: what the proposal has, whole
  if (inputOrder(base.parameters).length === 0) {
    return (
      <div {...stylex.props(w.panelScroll, w.reviewScroll)}>
        <ParametersTable parameters={formula.parameters} />
      </div>
    )
  }
  const { parameters, reordered } = parameterChanges(base.parameters, formula.parameters, locale)
  if (parameters.length === 0 && !reordered) {
    return (
      <div {...stylex.props(w.verdictBlock)} data-testid="formula-review-parameters-same">
        <span {...stylex.props(w.verdictWords)}>{m.review_parametersSame()}</span>
      </div>
    )
  }
  return (
    <div {...stylex.props(w.panelScroll, w.reviewScroll)}>
      <table {...stylex.props(w.reportTable)} data-testid="formula-review-parameters">
        <thead>
          <tr>
            <th {...stylex.props(w.reportHead)}>{m.parameters_label()}</th>
            <th {...stylex.props(w.reportHead, w.fit)}>{m.review_changeColumn()}</th>
            <th {...stylex.props(w.reportHead)}>{m.review_detailColumn()}</th>
          </tr>
        </thead>
        <tbody>
          {parameters.map((one) => (
            <tr key={one.key} data-parameter={one.key} data-change={one.kind}>
              <td {...stylex.props(w.reportCell)}>
                <span {...stylex.props(styles.name)}>
                  <span>{one.title}</span>
                  {one.key === one.title ? null : (
                    <span {...stylex.props(styles.key)}>{one.key}</span>
                  )}
                </span>
              </td>
              <td {...stylex.props(w.reportCell, w.fit)}>
                <span
                  {...stylex.props(
                    styles.kind,
                    one.kind === 'added' && styles.kindAdded,
                    one.kind === 'removed' && styles.kindRemoved,
                  )}
                >
                  {KIND[one.kind]()}
                </span>
              </td>
              <td {...stylex.props(w.reportCell)}>
                <span {...stylex.props(styles.lines)}>
                  {one.lines.map((line, index) => (
                    <span key={index} {...stylex.props(styles.line)}>
                      <span {...stylex.props(styles.label)}>{line.label}</span>
                      {line.before === null ? null : (
                        <span {...stylex.props(styles.was)}>{line.before}</span>
                      )}
                      {line.before === null || line.after === null ? null : (
                        <ArrowRightIcon size={11} aria-hidden {...stylex.props(styles.arrow)} />
                      )}
                      {line.after === null ? null : (
                        <span {...stylex.props(styles.now)}>{line.after}</span>
                      )}
                    </span>
                  ))}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {reordered ? <p {...stylex.props(w.note)}>{m.review_parametersReordered()}</p> : null}
    </div>
  )
}
