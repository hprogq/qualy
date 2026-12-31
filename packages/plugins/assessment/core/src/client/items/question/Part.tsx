import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PencilIcon } from 'lucide-react'
import { IconKey } from '@qualy/ui/icon-key'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// A part of the page of one question: its name, the way to where it is set,
// and what it is now.

const styles = stylex.create({
  part: {
    marginBlockStart: {
      default: 38,
      ':first-child': 0,
      [breakpoints.phone]: { default: 30, ':first-child': 0 },
    },
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: { default: '22px', [breakpoints.phone]: '25px' },
  },
  head: {
    display: 'flex',
    minHeight: { default: 28, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 4,
    marginBlockEnd: { default: 10, [breakpoints.phone]: 4 },
  },
  name: {
    margin: 0,
    fontSize: { default: 16, [breakpoints.phone]: 18 },
    lineHeight: '24px',
    fontWeight: 600,
    letterSpacing: '-0.006em',
  },
  key: {
    width: { default: 27, [breakpoints.phone]: 44 },
    height: { default: 28, [breakpoints.phone]: 44 },
  },
  glyph: {
    width: { default: 15, [breakpoints.phone]: 17 },
    height: { default: 15, [breakpoints.phone]: 17 },
  },
  quiet: { margin: 0, color: tokens.surfaceMutedForeground },
})

export function Part({
  name,
  onEdit,
  children,
  ...marks
}: {
  name: string
  /** the way to the page it is set on; none where nothing of it can be changed */
  onEdit?: (() => void) | undefined
  children: ReactNode
  'data-testid'?: string
}) {
  return (
    <section aria-label={name} data-enters="" {...marks} {...stylex.props(styles.part)}>
      <div {...stylex.props(styles.head)}>
        <h3 {...stylex.props(styles.name)}>{name}</h3>
        {onEdit !== undefined && (
          <IconKey
            label={m.question_editPart({ name })}
            title={m.question_editPart({ name })}
            onClick={onEdit}
            xstyle={styles.key}
          >
            <PencilIcon aria-hidden {...stylex.props(styles.glyph)} />
          </IconKey>
        )}
      </div>
      {children}
    </section>
  )
}

export const Quiet = ({ children }: { children: ReactNode }) => (
  <p {...stylex.props(styles.quiet)}>{children}</p>
)
