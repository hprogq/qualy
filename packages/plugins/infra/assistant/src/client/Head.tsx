import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronLeftIcon, EllipsisIcon, SquarePenIcon, XIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { close, icon } from './controls.tsx'
import { TitleEdit } from './TitleEdit.tsx'
import { shared } from './shared.styles.ts'

const s = stylex.create({
  phoneOnly: { display: { default: 'none', [breakpoints.phone]: 'contents' } },
  deskOnly: { display: { default: 'contents', [breakpoints.phone]: 'none' } },
  // the title is a key to the history: its ground shows on hover, reaching
  // past the text so the text itself stays on the column
  heading: {
    minWidth: 0,
    height: 34,
    paddingInline: 8,
    marginLeft: -8,
    gap: 4,
    borderRadius: 8,
    borderWidth: 0,
    cursor: 'pointer',
    color: t.foreground,
    backgroundColor: { default: 'transparent', ':hover': t.hoverSurface },
  },
})

/** the head of a view inside the panel, with its way back */
export function BackHead({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div {...stylex.props(shared.row, shared.head, shared.headBack)}>
      {icon(m.backChat(), <ChevronLeftIcon size={20} />, onBack)}
      <strong {...stylex.props(shared.grow, shared.title)}>{title}</strong>
    </div>
  )
}

export function Head({
  title,
  begun,
  busy,
  onHistory,
  onNew,
  onWork,
  onRename,
  onInfo,
}: {
  title: string
  /** there is a conversation to look into and to name */
  begun: boolean
  busy: boolean
  onHistory: () => void
  onNew: () => void
  onWork: () => void
  onRename: (title: string) => void
  onInfo: () => void
}) {
  const [renaming, rename] = useState(false)
  const heading = title || m.newChat()
  return (
    <div {...stylex.props(shared.row, shared.head)}>
      <span {...stylex.props(s.phoneOnly)}>
        {icon(m.minimize(), <ChevronLeftIcon size={20} />, close)}
      </span>
      {renaming && begun ? (
        <TitleEdit
          title={title}
          onDone={(next) => {
            rename(false)
            if (next && next !== title) onRename(next)
          }}
        />
      ) : (
        <button
          type="button"
          aria-label={m.historyOf({ title: heading })}
          title={heading}
          aria-expanded={false}
          {...stylex.props(shared.row, s.heading, shared.title)}
          onClick={onHistory}
        >
          <span {...stylex.props(shared.clip)}>{heading}</span>
          <ChevronDownIcon size={14} />
        </button>
      )}
      <span {...stylex.props(shared.grow)} />
      {icon(m.newChat(), <SquarePenIcon size={17} />, onNew, busy)}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label={m.menu()}>
            <EllipsisIcon size={18} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem disabled={!begun} onSelect={onWork}>
            {m.work()}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!begun} onSelect={() => rename(true)}>
            {m.rename()}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onInfo}>{m.info()}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <span {...stylex.props(s.deskOnly)}>{icon(m.close(), <XIcon size={18} />, close)}</span>
    </div>
  )
}
