import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon } from 'lucide-react'
import { KIND_ICON, type ValueKind } from '@qualy/ui/kind-icon'
import { a11yStyles } from '@qualy/ui/visually-hidden'
import { TYPE_LABEL } from '../../editor/words.ts'
import { paneStyles } from './pane-styles.ts'

// The frame of the lists on the page of fields: what a list is of and what
// to do in it, what its columns are, and rows of one height under one bar.

const styles = paneStyles

export function ListPane({
  part,
  shown,
  name,
  count,
  says,
  end,
  columns,
  foot,
  children,
}: {
  /** which of the lists it is, for whoever looks for it */
  part: string
  /** it is the one before the reader, where there is room for one */
  shown: boolean
  name: string
  count?: number | undefined
  says: ReactNode
  /** at the far end of the line it is named in */
  end?: ReactNode
  columns?: ReactNode
  foot?: ReactNode
  children?: ReactNode
}) {
  return (
    <section
      data-enters=""
      data-pane={part}
      data-testid={`fields-${part}`}
      aria-label={name}
      {...stylex.props(styles.pane, !shown && styles.away)}
    >
      <header {...stylex.props(styles.head)}>
        <h2 {...stylex.props(styles.title)}>
          {name}
          {count !== undefined && <span {...stylex.props(styles.count)}>{count}</span>}
        </h2>
        {end !== undefined && end !== null && <div {...stylex.props(styles.end)}>{end}</div>}
        <p {...stylex.props(styles.says)}>{says}</p>
      </header>
      {columns !== undefined && <div {...stylex.props(styles.columns)}>{columns}</div>}
      {children !== undefined && (
        <div data-roll="" {...stylex.props(styles.rows)}>
          {children}
        </div>
      )}
      {foot}
    </section>
  )
}

export function KindBadge({ type, dense = false }: { type: ValueKind; dense?: boolean }) {
  const Glyph = KIND_ICON[type]
  return (
    <span
      title={TYPE_LABEL[type]()}
      {...stylex.props(styles.badge, styles.badgeTight, dense && styles.badgeDense)}
    >
      <Glyph aria-hidden {...stylex.props(styles.glyph, dense && styles.glyphDense)} />
    </span>
  )
}

/** what a row is called, and which values it takes */
export function RowNames({
  name,
  unnamed,
  says,
  whole = says,
  tone,
  mark,
  dense = false,
  title,
  expanded,
  onOpen,
}: {
  name: string
  /** what stands there while it has no name */
  unnamed: string
  says: string
  /** all there is to say, where that is more */
  whole?: string | undefined
  tone?: 'due' | 'wrong' | undefined
  /** a small sign after the name */
  mark?: ReactNode
  dense?: boolean
  /** what a press does, or all of the values */
  title?: string
  expanded?: boolean
  onOpen?: ((event: React.MouseEvent<HTMLButtonElement>) => void) | undefined
}) {
  const inner = (
    <>
      <span {...stylex.props(styles.name, dense && styles.nameDense)}>
        <span title={name} {...stylex.props(styles.word, name === '' && styles.unnamed)}>
          {name === '' ? unnamed : name}
        </span>
        {mark}
      </span>
      <span
        title={whole}
        {...stylex.props(
          styles.sub,
          dense && styles.subDense,
          tone === 'due' && styles.due,
          tone === 'wrong' && styles.wrong,
        )}
      >
        {says}
      </span>
    </>
  )
  return onOpen === undefined ? (
    <div {...stylex.props(styles.names, dense && styles.namesDense)}>{inner}</div>
  ) : (
    <button
      type="button"
      data-row-opens=""
      title={title}
      aria-haspopup={expanded === undefined ? undefined : 'dialog'}
      aria-expanded={expanded}
      onClick={onOpen}
      {...stylex.props(styles.names, styles.opens, dense && styles.namesDense)}
    >
      {inner}
    </button>
  )
}

/** a tick with the words that say what it does beside it, or over its column */
export function Tick({
  on,
  port,
  label,
  wide = false,
  disabled = false,
  onPick,
  children,
}: {
  on: boolean | 'some'
  /** where a line to the next list goes from */
  port?: string
  label: string
  /** as wide as the column of values beside it leaves */
  wide?: boolean
  disabled?: boolean
  onPick: (on: boolean) => void
  children?: ReactNode
}) {
  return (
    <label
      title={label}
      {...stylex.props(
        stylex.defaultMarker(),
        styles.tick,
        wide && styles.tickWide,
        disabled && styles.tickHeld,
      )}
    >
      {children}
      <input
        ref={(input) => {
          if (input !== null) input.indeterminate = on === 'some'
        }}
        type="checkbox"
        aria-label={label}
        checked={on === true}
        disabled={disabled}
        onChange={() => onPick(on !== true)}
        {...stylex.props(a11yStyles.visuallyHidden)}
      />
      <span
        aria-hidden
        data-port={port}
        {...stylex.props(styles.box, on === true && styles.boxOn, disabled && styles.boxOff)}
      >
        {on === true ? (
          <CheckIcon {...stylex.props(styles.check)} />
        ) : on === 'some' ? (
          <span {...stylex.props(styles.some)} />
        ) : null}
      </span>
    </label>
  )
}
