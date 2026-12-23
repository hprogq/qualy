import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PencilIcon, Trash2Icon } from 'lucide-react'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import * as m from '#messages'
import { icon } from './controls.tsx'
import { TitleEdit } from './TitleEdit.tsx'
import { shared } from './shared.styles.ts'

const s = stylex.create({
  list: { display: 'flex', flexDirection: 'column', gap: 2, marginInline: -8 },
  entry: {
    minWidth: 0,
    gap: 4,
    paddingLeft: 8,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover': t.hoverSurface },
  },
  entryCurrent: { backgroundColor: t.selectedSurface },
  entryOpen: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 9,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: t.foreground,
    textAlign: 'start',
    cursor: 'pointer',
    font: 'inherit',
  },
  entryTime: {
    flexShrink: 0,
    fontSize: 12,
    color: t.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

// When a conversation was last active, as near as the reader needs it:
// the time today, "yesterday", then the date.
function lastActive(iso: string, lang: string) {
  const at = new Date(iso)
  const now = new Date()
  const day = (d: Date) => d.toDateString()
  if (day(at) === day(now))
    return at.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })
  const before = new Date(now)
  before.setDate(now.getDate() - 1)
  if (day(at) === day(before)) return m.yesterday()
  return at.toLocaleDateString(
    lang,
    at.getFullYear() === now.getFullYear()
      ? { month: 'short', day: 'numeric' }
      : { year: 'numeric', month: 'short', day: 'numeric' },
  )
}

interface Listed {
  readonly id: string
  readonly title: string
  readonly lastActiveAt: string
  readonly revision: number
}

export function History({
  id,
  items,
  loaded,
  onMore,
  onOpen,
  onRename,
  onErase,
  erasing,
}: {
  /** the one the panel is on */
  id: string
  items: readonly Listed[]
  loaded: boolean
  onMore: (() => void) | undefined
  onOpen: (id: string) => void
  onRename: (input: { id: string; revision: number; title: string }) => void
  onErase: (id: string, done: () => void) => void
  erasing: boolean
}) {
  const locale = useLocale()
  const [renaming, renameAs] = useState<string>()
  const [removing, remove] = useState<string>()
  return (
    <div {...stylex.props(shared.scroll)}>
      <div {...stylex.props(s.list)} data-testid="assistant-history">
        {items.map((x) => (
          <div key={x.id} {...stylex.props(shared.row, s.entry, x.id === id && s.entryCurrent)}>
            {renaming === x.id ? (
              <TitleEdit
                title={x.title}
                onDone={(title) => {
                  renameAs(undefined)
                  if (title && title !== x.title)
                    onRename({ id: x.id, revision: x.revision, title })
                }}
              />
            ) : (
              <button
                type="button"
                aria-current={x.id === id ? 'true' : undefined}
                {...stylex.props(s.entryOpen)}
                onClick={() => onOpen(x.id)}
              >
                <span {...stylex.props(shared.grow, shared.clip)}>{x.title || m.newChat()}</span>
                <span {...stylex.props(s.entryTime)}>{lastActive(x.lastActiveAt, locale)}</span>
              </button>
            )}
            {icon(m.rename(), <PencilIcon size={14} />, () => renameAs(x.id))}
            {icon(m.erase(), <Trash2Icon size={14} />, () => remove(x.id))}
          </div>
        ))}
      </div>
      {loaded && items.length === 0 && <p {...stylex.props(shared.quiet)}>{m.emptyHistory()}</p>}
      {onMore && (
        <Button variant="ghost" onClick={onMore}>
          {m.more()}
        </Button>
      )}
      <ConfirmDialog
        open={!!removing}
        title={m.erase()}
        description={m.confirmDelete()}
        confirmLabel={m.erase()}
        cancelLabel={m.cancel()}
        pending={erasing}
        tone="destructive"
        onConfirm={() => onErase(removing!, () => remove(undefined))}
        onCancel={() => remove(undefined)}
      />
    </div>
  )
}
