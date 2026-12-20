'use client'
import { useLocale } from '@qualy/web-i18n'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { Spinner } from '@qualy/ui/spinner'
import { HistoryIcon } from 'lucide-react'
import { askedLine, running, type Run } from './formula-assistant.ts'
import * as m from '#messages'

// The runs an author asked for on this formula, newest first, one press
// away from the head of the panel: picking one shows it again.

const styles = stylex.create({
  list: { display: 'flex', maxHeight: 320, flexDirection: 'column', overflowY: 'auto' },
  run: {
    display: 'flex',
    width: '100%',
    flexDirection: 'column',
    gap: 2,
    paddingBlock: 8,
    paddingInline: 12,
    borderWidth: 0,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    color: 'inherit',
    fontFamily: 'inherit',
    textAlign: 'start',
    cursor: 'pointer',
  },
  chosen: { backgroundColor: tokens.selectedSurface },
  asked: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
  },
  when: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 11,
    color: tokens.mutedForeground,
  },
  bad: { color: tokens.danger },
  empty: { margin: 0, padding: 16, fontSize: 12.5, color: tokens.mutedForeground },
  more: { display: 'flex', justifyContent: 'center', padding: 6 },
  spinner: { width: 11, height: 11 },
})

const INTENT = {
  check: m.formula_intentCheck,
  change: m.formula_intentChange,
  create: m.formula_intentCreate,
} as const

export function FormulaAssistantHistory({
  runs,
  chosen,
  more,
  onPick,
}: {
  readonly runs: readonly Run[]
  readonly chosen: string | null
  /** reads the next page, where there is one */
  readonly more: { readonly loading: boolean; readonly load: () => void } | null
  readonly onPick: (runId: string) => void
}) {
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  const time = new Intl.DateTimeFormat(locale, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="xs" data-testid="assistant-history">
          <HistoryIcon aria-hidden />
          {m.formula_history()}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" width={300} aria-label={m.formula_history()}>
        {runs.length === 0 ? (
          <p {...stylex.props(styles.empty)}>{m.formula_historyEmpty()}</p>
        ) : (
          <div {...stylex.props(styles.list)}>
            {runs.map((run) => (
              <button
                key={run.id}
                type="button"
                data-testid="assistant-history-run"
                data-run={run.id}
                aria-current={run.id === chosen ? 'true' : undefined}
                onClick={() => {
                  setOpen(false)
                  onPick(run.id)
                }}
                {...stylex.props(styles.run, run.id === chosen && styles.chosen)}
              >
                <span {...stylex.props(styles.asked)}>{askedLine(run)}</span>
                <span {...stylex.props(styles.when)}>
                  {running(run) ? <Spinner aria-hidden xstyle={styles.spinner} /> : null}
                  <span>{INTENT[run.intent]()}</span>
                  <span>{time.format(new Date(run.createdAt))}</span>
                  {run.status === 'failed' || run.status === 'cancelled' ? (
                    <span {...stylex.props(styles.bad)}>{m.status_failed()}</span>
                  ) : null}
                </span>
              </button>
            ))}
            {more === null ? null : (
              <div {...stylex.props(styles.more)}>
                <Button
                  variant="ghost"
                  size="xs"
                  data-testid="assistant-history-more"
                  disabled={more.loading}
                  onClick={more.load}
                >
                  {m.formula_historyMore()}
                </Button>
              </div>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
