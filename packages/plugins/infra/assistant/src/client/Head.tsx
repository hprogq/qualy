import { useRef, useState, type ReactNode } from 'react'
import { useQueryClient, type InfiniteData } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  EllipsisIcon,
  ListTodoIcon,
  PanelLeftIcon,
  PanelRightIcon,
  PencilIcon,
  PictureInPicture2Icon,
  ShieldCheckIcon,
  SquarePenIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { useApiQuery } from '@qualy/web-runtime'
import * as m from '#messages'
import { close } from './acts.ts'
import { client } from './api.ts'
import { IconAct } from './controls.tsx'
import type { Dock } from './dock.ts'
import { floats } from './dock-state.ts'
import { Erasing, HistoryList } from './History.tsx'
import { shared } from './shared.styles.ts'
import { useTalk } from './talk.ts'
import { TitleEdit } from './TitleEdit.tsx'

const TIGHT = '@media (max-width: 1427.98px)'
const s = stylex.create({
  // over the page it is led along the foot of the window by its head
  leads: { touchAction: 'none' },
  leadsHalf: { cursor: { default: 'grab', ':active': 'grabbing' } },
  leadsAuto: {
    cursor: { default: null, [TIGHT]: { default: 'grab', ':active': 'grabbing' } },
  },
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
  nameOn: { backgroundColor: t.hoverSurface },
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
  left,
  onSide,
  onLead,
}: {
  form: Dock['form']
  onForm: () => void
  /** it rests in the left corner, and how it is put into the other one without being led there */
  left: boolean
  onSide: () => void
  /** how far it was led since it was last asked, to the right; and that the hand has let go */
  onLead: (by: number, done: boolean) => void
}) {
  const talk = useTalk()
  const { look, turnTo, thread, id, phone: hand } = talk
  const [renaming, rename] = useState(false)
  const [erasing, askErase] = useState<{ readonly id: string; readonly title: string } | null>(null)
  const [listed, list] = useState(false)
  const from = useRef<number | null>(null)
  const known = useListedTitle(id)
  const title = thread?.conversation.title ?? known ?? ''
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
      {...stylex.props(
        shared.head,
        !hand && s.leads,
        !hand && (form === 'half' ? s.leadsHalf : form === undefined && s.leadsAuto),
      )}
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
        <Past hand={hand} open={listed} onOpen={list} onErase={askErase}>
          <button
            type="button"
            aria-label={m.historyOf({ title: heading || m.name() })}
            title={m.history()}
            {...stylex.props(s.name, listed && s.nameOn)}
            {...(hand ? { onClick: () => turnTo('history') } : {})}
          >
            <h2 {...stylex.props(shared.title, shared.clip)}>{heading}</h2>
            <ChevronDownIcon size={15} aria-hidden {...stylex.props(s.chevron)} />
          </button>
        </Past>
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
            <DropdownMenuItem disabled={!begun} onSelect={() => askErase({ id, title })}>
              <Trash2Icon />
              {m.erase()}
            </DropdownMenuItem>
            {!hand && <SideItem form={form} left={left} onSide={onSide} />}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => turnTo('info')}>
              <ShieldCheckIcon />
              {m.info()}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {shut}
      <Erasing one={erasing} onClose={() => askErase(null)} />
    </header>
  )
}

/**
 * Into the other corner, for whoever does not lead it there. Only a menu that
 * is open draws it, so there is a window to ask.
 */
function SideItem({
  form,
  left,
  onSide,
}: {
  form: Dock['form']
  left: boolean
  onSide: () => void
}) {
  if (!floats(form)) return null
  return (
    <DropdownMenuItem onSelect={onSide}>
      {left ? <PanelRightIcon /> : <PanelLeftIcon />}
      {left ? m.toRight() : m.toLeft()}
    </DropdownMenuItem>
  )
}

/** the conversations before this one: they hang from its title, and in a hand take its place */
function Past({
  hand,
  open,
  onOpen,
  onErase,
  children,
}: {
  hand: boolean
  open: boolean
  onOpen: (open: boolean) => void
  onErase: (one: { readonly id: string; readonly title: string }) => void
  children: ReactNode
}) {
  if (hand) return children
  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} width={340} aria-label={m.history()}>
        <HistoryList
          hangs
          onGone={() => onOpen(false)}
          onErase={(one) => {
            onOpen(false)
            onErase(one)
          }}
        />
      </PopoverContent>
    </Popover>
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
