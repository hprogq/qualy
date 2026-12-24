import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { Button } from '@qualy/ui/button'
import { Spinner } from '@qualy/ui/spinner'
import { toast } from '@qualy/ui/toast'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { CopyIcon } from 'lucide-react'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import * as m from '#messages'

const styles = stylex.create({
  waiting: {
    display: 'flex',
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 200,
  },
  wide: { width: '100%' },
  digest: { display: 'inline-flex', alignItems: 'center', gap: 4 },
  digestHead: { fontSize: 12 },
  copy: {
    display: 'inline-flex',
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
    borderRadius: 6,
    padding: 0,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
})

/**
 * Something of the history that is not on screen yet. One that is not there -
 * an address somebody kept - is said so, with the way back to the draft rather
 * than another try; one that could not be read gets another try as well.
 */
export function FrozenPending({
  read,
  missing,
  onBack,
}: {
  readonly read: {
    readonly isError: boolean
    readonly error: unknown
    readonly isFetching: boolean
    readonly refetch: () => unknown
  }
  /** the refusal that says there is no such state */
  readonly missing: string
  readonly onBack: () => void
}) {
  const loadFailure = useLoadFailure()
  if (!read.isError) {
    return (
      <div role="status" {...stylex.props(styles.waiting)}>
        <Spinner aria-label={m.editor_loading()} />
      </div>
    )
  }
  const failure = loadFailure.of(read.error, { missing: [missing] })
  return (
    <div {...stylex.props(styles.waiting)}>
      <LoadFailure
        size="section"
        failure={failure}
        onRetry={() => void read.refetch()}
        retrying={read.isFetching}
        extra={
          <Button size="sm" variant={failure.retryable ? 'outline' : 'default'} onClick={onBack}>
            {m.history_backToDraft()}
          </Button>
        }
      />
    </div>
  )
}

/** the one decision there is about it: the bar's last key, and a phone's foot */
export function RestoreKey({
  testId,
  wide,
  disabled,
  icon,
  children,
  onRestore,
}: {
  readonly testId: string
  readonly wide: boolean
  readonly disabled: boolean
  readonly icon: ReactNode
  readonly children: ReactNode
  readonly onRestore: () => void
}) {
  return (
    <Button
      size={wide ? 'lg' : 'sm'}
      data-testid={testId}
      disabled={disabled}
      onClick={onRestore}
      className={wide ? stylex.props(styles.wide).className : undefined}
    >
      {icon}
      {children}
    </Button>
  )
}

/** facts as a label over a value */
export const Facts = ({
  testId,
  items,
}: {
  readonly testId: string
  readonly items: readonly (readonly [label: string, value: ReactNode])[]
}) => (
  <dl data-testid={testId} {...stylex.props(w.facts)}>
    {items.map(([label, value]) => (
      <div key={label} {...stylex.props(w.fact)}>
        <dt {...stylex.props(w.factLabel)}>{label}</dt>
        <dd {...stylex.props(w.factValue)}>{value}</dd>
      </div>
    ))}
  </dl>
)

/**
 * A digest is an identity to compare, not a number to read: its head is enough
 * to tell two apart on screen, and the whole of it is one press away.
 */
export const Digest = ({ value }: { readonly value: string }) => (
  <span {...stylex.props(styles.digest)}>
    <code {...stylex.props(w.code, styles.digestHead)}>{value.slice(0, 12)}</code>
    <button
      type="button"
      data-testid="formula-copy-digest"
      aria-label={m.release_copyValue()}
      onClick={() => {
        void navigator.clipboard
          ?.writeText(value)
          .then(() => toast.success(m.release_copied()))
          .catch(() => toast.error(m.release_copyFailed()))
      }}
      {...stylex.props(styles.copy)}
    >
      <CopyIcon size={13} aria-hidden />
    </button>
  </span>
)
