'use client'
import { useLocale } from '@qualy/web-i18n'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { Spinner } from '@qualy/ui/spinner'
import { HistoryIcon, InfoIcon, SquarePenIcon } from 'lucide-react'
import { askedLine, running, type Run } from './formula-assistant.ts'
import * as m from '#messages'

const styles = stylex.create({
  controls: { display: 'flex', alignItems: 'center' },
  list: {
    display: 'flex',
    maxHeight: 'min(420px, 60vh)',
    flexDirection: 'column',
    overflowY: 'auto',
    gap: 2,
    overscrollBehavior: 'contain',
  },
  run: {
    display: 'flex',
    flexShrink: 0,
    width: '100%',
    alignItems: 'center',
    gap: 8,
    paddingBlock: 9,
    paddingInline: 9,
    borderWidth: 0,
    borderRadius: tokens.radiusMd,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    color: 'inherit',
    fontFamily: 'inherit',
    textAlign: 'start',
    cursor: 'pointer',
  },
  chosen: { backgroundColor: tokens.selectedSurface },
  asked: {
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
  },
  when: { flexShrink: 0, fontSize: 11, color: tokens.mutedForeground },
  bad: { color: tokens.danger },
  empty: { margin: 0, padding: 8, fontSize: 12.5, color: tokens.mutedForeground },
  privacy: { margin: 0, fontSize: 12.5, lineHeight: 1.65 },
  spinner: { width: 11, height: 11 },
})

interface Conversation {
  readonly id: string
  readonly lastAt: string
  readonly first: Run
  readonly latest: Run
}

export function FormulaAssistantHistory({
  conversations,
  chosen,
  more,
  disabled,
  onPick,
  onNew,
}: {
  readonly conversations: readonly Conversation[]
  readonly chosen: string | null
  readonly more: { readonly loading: boolean; readonly load: () => void } | null
  readonly disabled: boolean
  readonly onPick: (entry: Conversation) => void
  readonly onNew: () => void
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
    <div {...stylex.props(styles.controls)}>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            data-testid="assistant-privacy"
            title={m.formula_privacy()}
            aria-label={m.formula_privacy()}
          >
            <InfoIcon aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" width={290} aria-label={m.formula_privacy()}>
          <p {...stylex.props(styles.privacy)}>{m.formula_sendHintOnward()}</p>
        </PopoverContent>
      </Popover>
      <Button
        variant="ghost"
        size="icon-sm"
        data-testid="assistant-new"
        title={m.formula_new()}
        aria-label={m.formula_new()}
        disabled={disabled || chosen === null}
        onClick={onNew}
      >
        <SquarePenIcon aria-hidden />
      </Button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="xs" disabled={disabled} data-testid="assistant-history">
            <HistoryIcon aria-hidden />
            {m.formula_history()}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" width={330} aria-label={m.formula_history()}>
          {conversations.length === 0 ? (
            <p {...stylex.props(styles.empty)}>{m.formula_historyEmpty()}</p>
          ) : (
            <div
              {...stylex.props(styles.list)}
              data-testid="assistant-history-list"
              onScroll={(event) => {
                const el = event.currentTarget
                if (more && !more.loading && el.scrollHeight - el.clientHeight - el.scrollTop < 32)
                  more.load()
              }}
            >
              {conversations.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  data-testid="assistant-history-run"
                  data-run={entry.id}
                  title={askedLine(entry.first)}
                  aria-current={entry.id === chosen ? 'true' : undefined}
                  onClick={() => {
                    setOpen(false)
                    onPick(entry)
                  }}
                  {...stylex.props(styles.run, entry.id === chosen && styles.chosen)}
                >
                  <span {...stylex.props(styles.asked)}>{askedLine(entry.first)}</span>
                  {running(entry.latest) ? <Spinner aria-hidden xstyle={styles.spinner} /> : null}
                  {entry.latest.status === 'failed' || entry.latest.status === 'cancelled' ? (
                    <span {...stylex.props(styles.bad)}>{m.status_failed()}</span>
                  ) : null}
                  <span {...stylex.props(styles.when)}>{time.format(new Date(entry.lastAt))}</span>
                </button>
              ))}
              {more === null ? null : (
                <Button
                  variant="ghost"
                  size="xs"
                  data-testid="assistant-history-more"
                  disabled={more.loading}
                  onClick={more.load}
                >
                  {m.formula_historyMore()}
                </Button>
              )}
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  )
}
