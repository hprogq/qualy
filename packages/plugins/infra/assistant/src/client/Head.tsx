import { useRef, useState } from 'react'
import { useQueryClient, type InfiniteData } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  EllipsisIcon,
  ListTodoIcon,
  PanelRightIcon,
  PencilIcon,
  PictureInPicture2Icon,
  ShieldCheckIcon,
  SquarePenIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { useApiQuery } from '@qualy/web-runtime'
import * as m from '#messages'
import { close } from './acts.ts'
import { client } from './api.ts'
import { IconAct } from './controls.tsx'
import type { Dock } from './dock.ts'
import { shared } from './shared.styles.ts'
import { useTalk } from './talk.ts'
import { TitleEdit } from './TitleEdit.tsx'

const TIGHT = '@media (max-width: 1427.98px)'
const s = stylex.create({
  // over the page it is led along the foot of the window by its head
  leads: { touchAction: 'none' },
  // the title is the way to every other conversation: its ground reaches past
  // the words, which stand on the line everything under them begins at
  name: {
    display: 'flex',
    minWidth: 0,
    height: { default: 34, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 5,
    margin: 0,
    paddingBlock: 0,
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: { default: 8, [breakpoints.phone]: 10 },
    color: t.foreground,
    font: 'inherit',
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': t.hoverSurface },
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${t.focusRing}` },
  },
  chevron: { flexShrink: 0, color: t.mutedForeground },
  back: { marginInlineStart: -4 },
  // the form is chosen on a window that has room for both, and in no hand
  form: {
    display: {
      default: null,
      [breakpoints.phone]: 'none',
      '@media (max-width: 1199.98px)': 'none',
    },
  },
  asDock: { display: { default: 'contents', [TIGHT]: 'none' } },
  asHalf: { display: { default: 'none', [TIGHT]: 'contents' } },
  // in a hand the way out is where it is on every sheet
  shut: {
    display: 'grid',
    width: { default: 34, [breakpoints.phone]: 30 },
    height: { default: 34, [breakpoints.phone]: 30 },
    placeItems: 'center',
    borderRadius: { default: 8, [breakpoints.phone]: '50%' },
    backgroundColor: { default: 'transparent', [breakpoints.phone]: t.surfaceMuted },
  },
  glyph: { width: 17, height: 17, flexShrink: 0 },
})

interface Listed {
  readonly items: readonly { readonly id: string; readonly title: string }[]
}
/** what the list it was chosen from calls a conversation that is still on its way */
function useListedTitle(id: string) {
  const cache = useQueryClient()
  const key = useApiQuery(client).assistant.listConversations.key({ query: {} })
  const listed = cache.getQueryData<InfiniteData<Listed>>(key)?.pages
  return listed?.flatMap(({ items }) => items).find((one) => one.id === id)?.title
}

/** the head of the panel, or of what is looked at in the place of the conversation */
export function Head({
  form,
  onForm,
  onLead,
}: {
  form: Dock['form']
  onForm: () => void
  /** how far it was led since it was last asked, to the right; and that the hand has let go */
  onLead: (by: number, done: boolean) => void
}) {
  const talk = useTalk()
  const { look, turnTo, thread, id, phone: hand } = talk
  const [renaming, rename] = useState(false)
  const [erasing, askErase] = useState(false)
  const from = useRef<number | null>(null)
  const listed = useListedTitle(id)
  const title = thread?.conversation.title ?? listed ?? ''
  const begun = !!id && !!thread
  const heading = id ? title || (begun ? m.newChat() : '') : m.name()
  const away =
    look === 'talk' ? null : { history: m.history(), work: m.work(), info: m.info() }[look]
  const fresh = (
    <IconAct label={m.newChat()} disabled={talk.processing} onPress={() => talk.switchTo('')}>
      <SquarePenIcon {...stylex.props(s.glyph)} />
    </IconAct>
  )
  const shut = (
    <IconAct label={m.close()} onPress={close}>
      <span {...stylex.props(s.shut)}>
        <XIcon {...stylex.props(s.glyph)} />
      </span>
    </IconAct>
  )
  return (
    <header
      data-sheet-grab={hand ? '' : undefined}
      {...stylex.props(shared.head, !hand && s.leads)}
      {...(hand
        ? {}
        : {
            onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
              if ((e.target as HTMLElement).closest('button, input')) return
              from.current = e.clientX
              e.currentTarget.setPointerCapture(e.pointerId)
            },
            onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
              if (from.current === null) return
              onLead(e.clientX - from.current, false)
              from.current = e.clientX
            },
            onPointerUp: () => {
              if (from.current === null) return
              from.current = null
              onLead(0, true)
            },
          })}
    >
      {away !== null ? (
        <>
          <IconAct label={m.back()} xstyle={s.back} onPress={() => turnTo('talk')}>
            <ArrowLeftIcon size={18} />
          </IconAct>
          <h2 {...stylex.props(shared.title, shared.clip)}>{away}</h2>
        </>
      ) : renaming && begun ? (
        <TitleEdit
          title={title}
          onDone={(next) => {
            rename(false)
            if (next && next !== title)
              talk.rename({ id, revision: thread.conversation.revision, title: next })
          }}
        />
      ) : (
        <button
          type="button"
          aria-label={m.historyOf({ title: heading || m.name() })}
          title={m.history()}
          {...stylex.props(s.name)}
          onClick={() => turnTo('history')}
        >
          <h2 {...stylex.props(shared.title, shared.clip)}>{heading}</h2>
          <ChevronDownIcon size={15} aria-hidden {...stylex.props(s.chevron)} />
        </button>
      )}
      <span {...stylex.props(shared.grow)} />
      {look === 'history' ? fresh : look === 'talk' && id ? fresh : null}
      <FormKey form={form} onForm={onForm} />
      {look === 'talk' && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              title={m.menu()}
              aria-label={m.menu()}
              {...stylex.props(shared.key)}
            >
              <EllipsisIcon size={18} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem disabled={!begun} onSelect={() => turnTo('work')}>
              <ListTodoIcon />
              {m.work()}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!begun} onSelect={() => rename(true)}>
              <PencilIcon />
              {m.rename()}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!begun} onSelect={() => askErase(true)}>
              <Trash2Icon />
              {m.erase()}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => turnTo('info')}>
              <ShieldCheckIcon />
              {m.info()}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {shut}
      <ConfirmDialog
        open={erasing}
        title={m.eraseAsk()}
        description={m.confirmDelete()}
        confirmLabel={m.erase()}
        cancelLabel={m.cancel()}
        pending={talk.erasing}
        tone="destructive"
        onConfirm={() => talk.erase(id, () => askErase(false))}
        onCancel={() => askErase(false)}
      />
    </header>
  )
}

/**
 * Beside the page, or over the foot of it. The stylesheet knows which of the
 * two it is where the reader has not said, so the right key is in the html.
 */
function FormKey({ form, onForm }: { form: Dock['form']; onForm: () => void }) {
  const toHalf = (
    <IconAct label={m.formHalf()} onPress={onForm}>
      <PictureInPicture2Icon {...stylex.props(s.glyph)} />
    </IconAct>
  )
  const toDock = (
    <IconAct label={m.formDock()} onPress={onForm}>
      <PanelRightIcon {...stylex.props(s.glyph)} />
    </IconAct>
  )
  return (
    <span {...stylex.props(s.form)}>
      {form === 'dock' ? (
        toHalf
      ) : form === 'half' ? (
        toDock
      ) : (
        <>
          <span {...stylex.props(s.asDock)}>{toHalf}</span>
          <span {...stylex.props(s.asHalf)}>{toDock}</span>
        </>
      )}
    </span>
  )
}
