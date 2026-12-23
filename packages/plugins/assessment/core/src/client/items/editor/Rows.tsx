import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { GripVerticalIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { form } from './form.stylex.ts'

// The pieces every part of the form is put together from.
//
// A part is a name over one card, and a card is rows: a setting with its
// label beside it, or a table's line. Nothing else has a border of its own,
// so the form reads as one page of settings rather than as a stack of boxes.
//
// Weight comes from three things and nothing else: a name at 500, a type as
// a small grey tag, and a range of numbers in the text's own colour. What
// describes is 12px grey. A row that still waits is not tinted; a row that
// is wrong says so in one red line under the thing that is wrong.

const styles = stylex.create({
  // room above for the bar's rule when the part is scrolled to
  section: { display: 'flex', flexDirection: 'column', gap: 8, scrollMarginTop: 20 },
  sectionHead: {
    display: 'flex',
    minWidth: 0,
    minHeight: 24,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 4,
  },
  sectionTitle: { margin: 0, fontSize: 13, fontWeight: 600 },
  sectionNote: { minWidth: 0, fontSize: 12, color: tokens.mutedForeground },
  sectionEnd: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  aside: { flexShrink: 0, maxWidth: '100%', fontSize: 12 },
  asideError: { color: tokens.danger },
  asidePending: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    color: tokens.warningForeground,
  },
  card: {
    overflow: 'hidden',
    borderRadius: 10,
    backgroundColor: tokens.background,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    boxSizing: 'border-box',
  },
  // ---- a setting --------------------------------------------------------
  setting: {
    display: 'grid',
    minWidth: 0,
    gridTemplateColumns: { default: '104px minmax(0, 1fr)', [form.narrow]: 'minmax(0, 1fr)' },
    columnGap: 12,
    rowGap: 4,
    alignItems: 'start',
    paddingInline: 14,
    paddingBlock: 8,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  // on the centre line of the control it names, which is 34px tall
  settingLabel: {
    paddingTop: { default: 7, [form.narrow]: 2 },
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  settingBody: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 4 },
  settingHint: {
    margin: 0,
    fontSize: 12,
    lineHeight: 1.5,
    color: tokens.mutedForeground,
    textWrap: 'pretty',
  },
  problem: { margin: 0, fontSize: 12, lineHeight: 1.5, color: tokens.danger },
  // ---- what a row takes -------------------------------------------------
  takes: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 8 },
  takesWrap: { flexWrap: 'wrap', rowGap: 4, columnGap: 6 },
  typeTag: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    height: 20,
    paddingInline: 7,
    borderRadius: 5,
    backgroundColor: tokens.surfaceMuted,
    fontSize: 11.5,
    fontWeight: 500,
    color: tokens.foreground,
    whiteSpace: 'nowrap',
  },
  range: {
    flexShrink: 0,
    fontVariantNumeric: 'tabular-nums',
    fontSize: 12.5,
    color: tokens.foreground,
    whiteSpace: 'nowrap',
  },
  note: { flexShrink: 0, fontSize: 12, color: tokens.mutedForeground, whiteSpace: 'nowrap' },
  names: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  namesWrap: { whiteSpace: 'normal', overflow: 'visible', fontSize: 12 },
  count: {
    flexShrink: 0,
    fontVariantNumeric: 'tabular-nums',
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  handle: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: `color-mix(in oklab, ${tokens.mutedForeground} 50%, transparent)`,
    cursor: { default: 'grab', ':active': 'grabbing' },
  },
  tag: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 5,
    height: 18,
    paddingInline: 6,
    borderRadius: 5,
    backgroundColor: tokens.surfaceMuted,
    fontSize: 11,
    fontWeight: 500,
    color: tokens.foreground,
    whiteSpace: 'nowrap',
  },
  tagOutline: {
    backgroundColor: 'transparent',
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  tagTall: { height: 22, paddingInline: 8, borderRadius: 6, fontSize: 11.5 },
  tagOk: {
    backgroundColor: `color-mix(in oklab, ${tokens.success} 14%, transparent)`,
    color: tokens.successForeground,
  },
  dot: { width: 6, height: 6, flexShrink: 0, borderRadius: '9999px' },
  dotOk: { backgroundColor: tokens.success },
  dotPending: { backgroundColor: tokens.warning },
  dotError: { backgroundColor: tokens.danger },
  dotQuiet: { backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 60%, transparent)` },
  pending: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 12,
    color: tokens.warningForeground,
    whiteSpace: 'nowrap',
  },
  // ---- the line a card ends with ------------------------------------------
  foot: {
    display: 'flex',
    minWidth: 0,
    minHeight: 40,
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 12,
  },
  footAction: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingInline: 14,
    fontFamily: 'inherit',
    fontSize: 13,
    fontWeight: 500,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    borderWidth: 0,
    cursor: { default: 'pointer', ':disabled': 'default' },
    textAlign: 'start',
  },
  empty: {
    display: 'flex',
    alignItems: 'center',
    minHeight: 44,
    paddingInline: 14,
    fontSize: 13,
    color: tokens.mutedForeground,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  icon12: { width: 12, height: 12 },
})

/** what a part of the form says about itself at its far end: how many are wrong, or how many wait */
export function SectionCount({
  tone,
  children,
}: {
  tone: 'error' | 'pending'
  children: ReactNode
}) {
  return tone === 'error' ? (
    <span {...stylex.props(styles.aside, styles.asideError)} data-tone="error">
      {children}
    </span>
  ) : (
    <span {...stylex.props(styles.aside, styles.asidePending)} data-tone="pending">
      <Dot tone="pending" />
      {children}
    </span>
  )
}

/** one part of the form: its name, what it says of itself, and what can be done to all of it */
export function FormPart({
  title,
  area,
  note,
  count,
  actions,
  children,
  testId,
  block,
}: {
  title: string
  /** which part this is, so the list beside the form can go to it */
  area: string
  /** a few quiet words beside the name, for a part whose name does not say when it is used */
  note?: string
  /** a count of what is wrong or waiting in it */
  count?: ReactNode
  /** what can be done to the part as a whole, at the far end of its heading */
  actions?: ReactNode
  children: ReactNode
  testId?: string
  /** the block the whole part is, where it is one */
  block?: string
}) {
  return (
    <section
      {...stylex.props(styles.section)}
      data-testid={testId}
      data-area={area}
      data-block={block}
    >
      <div {...stylex.props(styles.sectionHead)}>
        <h2 {...stylex.props(styles.sectionTitle)}>{title}</h2>
        {note !== undefined && <span {...stylex.props(styles.sectionNote)}>{note}</span>}
        {count}
        {actions !== undefined && <span {...stylex.props(styles.sectionEnd)}>{actions}</span>}
      </div>
      {children}
    </section>
  )
}

export function FormCard({
  children,
  testId,
  block,
  data,
}: {
  children: ReactNode
  testId?: string
  block?: string
  data?: Readonly<Record<`data-${string}`, string | number | boolean>>
}) {
  return (
    <div {...stylex.props(styles.card)} data-testid={testId} data-block={block} {...data}>
      {children}
    </div>
  )
}

/**
 * One setting: what it is called beside what it is set to.
 *
 * The label is the control's own where the row holds one control, named by
 * `labelFor`; where it holds a group of them the group takes its name from
 * `labelId`.
 */
export function Setting({
  label,
  labelFor,
  labelId,
  hint,
  hintId,
  problem,
  problemTestId,
  block,
  testId,
  children,
}: {
  label: string
  labelFor?: string
  labelId?: string
  /** what the present choice means, under the control */
  hint?: ReactNode
  hintId?: string
  /** what is wrong with it, already in words */
  problem?: string | undefined
  problemTestId?: string
  block?: string
  testId?: string
  children: ReactNode
}) {
  return (
    <div {...stylex.props(styles.setting)} data-block={block} data-testid={testId}>
      {labelFor === undefined ? (
        <span id={labelId} {...stylex.props(styles.settingLabel)}>
          {label}
        </span>
      ) : (
        <label htmlFor={labelFor} {...stylex.props(styles.settingLabel)}>
          {label}
        </label>
      )}
      <div {...stylex.props(styles.settingBody)}>
        {children}
        {problem !== undefined && (
          <ProblemLine testId={problemTestId ?? 'setting-problem'}>{problem}</ProblemLine>
        )}
        {hint !== undefined && hint !== '' && (
          <p id={hintId} {...stylex.props(styles.settingHint)}>
            {hint}
          </p>
        )}
      </div>
    </div>
  )
}

/** what is wrong, in one red line under the thing it is about */
export function ProblemLine({
  children,
  testId,
  code,
  block,
}: {
  children: ReactNode
  testId?: string
  code?: string
  block?: string
}) {
  return (
    <p
      {...stylex.props(styles.problem)}
      role="alert"
      data-testid={testId}
      data-code={code}
      data-block={block}
    >
      {children}
    </p>
  )
}

/**
 * What a row takes: the kind as a tag, then a range of numbers, a quiet
 * note, or a run of names. Names are cut with an ellipsis rather
 * than wrapped - the whole list is in the row's title, and in the panel the
 * row opens - and a run that has been narrowed says how far, as kept over
 * offered, which stays readable however long the names are.
 */
export function TakesCell({
  kind,
  range,
  note,
  names,
  separator,
  count,
  wrap = false,
}: {
  kind: string
  range?: string | undefined
  note?: string | undefined
  names?: readonly string[] | undefined
  /** what stands between two names in this language */
  separator: string
  /** kept over offered, for a run that was narrowed */
  count?: string | undefined
  /** let the cell wrap onto a second line, for a row that is tall anyway */
  wrap?: boolean
}) {
  const said = names === undefined || names.length === 0 ? undefined : names.join(separator)
  return (
    <span {...stylex.props(styles.takes, wrap && styles.takesWrap)} title={said}>
      <span {...stylex.props(styles.typeTag)} data-testid="type-tag">
        {kind}
      </span>
      {range !== undefined && <span {...stylex.props(styles.range)}>{range}</span>}
      {note !== undefined && <span {...stylex.props(styles.note)}>{note}</span>}
      {said !== undefined && (
        <span {...stylex.props(styles.names, wrap && styles.namesWrap)} data-testid="takes-names">
          {said}
        </span>
      )}
      {count !== undefined && (
        <span {...stylex.props(styles.count)} data-testid="takes-count">
          {count}
        </span>
      )}
    </span>
  )
}

export function DragHandle({ onPress, onRelease }: { onPress: () => void; onRelease: () => void }) {
  return (
    <span
      aria-hidden
      onPointerDown={onPress}
      onPointerUp={onRelease}
      {...stylex.props(styles.handle)}
    >
      <GripVerticalIcon {...stylex.props(styles.icon12)} />
    </span>
  )
}

export function Tag({
  children,
  outline = false,
  tall = false,
  tone,
  testId,
}: {
  children: ReactNode
  outline?: boolean
  tall?: boolean
  /** in force, for a state worth finding at a glance */
  tone?: 'ok'
  testId?: string
}) {
  return (
    <span
      {...stylex.props(
        styles.tag,
        outline && styles.tagOutline,
        tall && styles.tagTall,
        tone === 'ok' && styles.tagOk,
      )}
      data-testid={testId}
    >
      {children}
    </span>
  )
}

export function Dot({ tone }: { tone: 'ok' | 'pending' | 'error' | 'quiet' }) {
  return (
    <span
      aria-hidden
      data-tone={tone}
      {...stylex.props(
        styles.dot,
        tone === 'ok'
          ? styles.dotOk
          : tone === 'pending'
            ? styles.dotPending
            : tone === 'error'
              ? styles.dotError
              : styles.dotQuiet,
      )}
    />
  )
}

/** the amber words beside a control that still waits for an answer */
export function PendingMark({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <span {...stylex.props(styles.pending)} data-testid={testId}>
      <Dot tone="pending" />
      {children}
    </span>
  )
}

/** the last line of a card: one more of what it holds, and whatever else is said of them all */
export function CardFoot({ children }: { children: ReactNode }) {
  return <div {...stylex.props(styles.foot)}>{children}</div>
}

export function FootAction({
  icon,
  label,
  disabled = false,
  onClick,
  testId,
}: {
  icon?: ReactNode
  label: string
  disabled?: boolean
  onClick: () => void
  testId?: string
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      {...stylex.props(styles.footAction)}
      onClick={onClick}
      data-testid={testId}
    >
      {icon}
      {label}
    </button>
  )
}

export function EmptyRow({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div {...stylex.props(styles.empty)} data-testid={testId}>
      {children}
    </div>
  )
}
