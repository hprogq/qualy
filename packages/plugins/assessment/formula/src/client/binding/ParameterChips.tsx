import * as stylex from '@stylexjs/stylex'
import { KIND_ICON } from '@qualy/ui/kind-icon'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Marked } from '@qualy/web-table/marked'
import type { ParameterName } from './parameters-of.ts'
import * as m from '#messages'

// What a formula takes, each by its name and the sign of its kind.

const styles = stylex.create({
  list: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexWrap: 'wrap',
    gap: 6,
    margin: 0,
    padding: 0,
    listStyle: 'none',
  },
  chip: {
    display: 'flex',
    maxWidth: '100%',
    minHeight: 28,
    boxSizing: 'border-box',
    alignItems: 'center',
    gap: 6,
    paddingInline: '8px 10px',
    borderRadius: 8,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  glyph: { width: 13, height: 13, flexShrink: 0 },
  words: { minWidth: 0, overflowWrap: 'anywhere' },
  rest: { paddingInline: 6, backgroundColor: 'transparent' },
})

export function ParameterChips({
  parameters,
  most = parameters.length,
  sought = '',
}: {
  parameters: readonly ParameterName[]
  /** how many of them are shown before the rest are counted */
  most?: number
  sought?: string
}) {
  const shown = parameters.length > most + 1 ? parameters.slice(0, most) : parameters
  return (
    <ul {...stylex.props(styles.list)}>
      {shown.map(({ key, name, kind }) => {
        const Glyph = KIND_ICON[kind]
        return (
          <li key={key} {...stylex.props(styles.chip)}>
            <Glyph aria-hidden {...stylex.props(styles.glyph)} />
            <span {...stylex.props(styles.words)}>
              <Marked text={name} sought={sought} />
            </span>
          </li>
        )
      })}
      {shown.length < parameters.length && (
        <li {...stylex.props(styles.chip, styles.rest)}>
          {m.binding_rest({ count: parameters.length - shown.length })}
        </li>
      )}
    </ul>
  )
}
