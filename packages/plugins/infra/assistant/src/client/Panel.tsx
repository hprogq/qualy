'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient, useInfiniteQuery } from '@tanstack/react-query'
import { useQuery } from '@qualy/web-runtime/query'
import {
  useApi,
  useApiQuery,
  useRunApi,
  useApiMutation,
  useAssistant,
  updateAssistant,
  useManifest,
  cursorPages,
  UiSlot,
} from '@qualy/web-runtime'
import { changeActions } from '@qualy/ui-contract'
import { upload } from '@qualy/plugin-storage/client'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { Spinner } from '@qualy/ui/spinner'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@qualy/ui/dropdown-menu'
import { Markdown } from '@qualy/ui/markdown'
import { toast } from '@qualy/ui/toast'
import { RadioGroup, RadioGroupItem } from '@qualy/ui/radio-group'
import {
  SparklesIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ChevronLeftIcon,
  PlusIcon,
  EllipsisIcon,
  XIcon,
  PaperclipIcon,
  ArrowUpIcon,
  SquareIcon,
  FunctionSquareIcon,
  CheckIcon,
  Trash2Icon,
} from 'lucide-react'
import * as stylex from '@stylexjs/stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import type { message, Work, Answer } from '../api.ts'
import { client } from './api.ts'
import * as m from '#messages'

const s = stylex.create({
  panel: {
    position: 'relative',
    zIndex: 1,
    height: '100dvh',
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    borderLeftStyle: 'solid',
    borderLeftWidth: 1,
    borderLeftColor: t.border,
    backgroundColor: t.surface,
    color: t.foreground,
    fontSize: 14,
    lineHeight: 1.7,
    overflowWrap: 'anywhere',
  },
  head: {
    height: 52,
    borderBottomStyle: 'solid',
    borderBottomWidth: 1,
    borderBottomColor: t.border,
    paddingInline: 10,
    flexShrink: 0,
  },
  row: { display: 'flex', alignItems: 'center', gap: 7 },
  grow: { flexGrow: 1, minWidth: 0 },
  title: { fontSize: 14, fontWeight: 600 },
  scroll: {
    overflowY: 'auto',
    flexGrow: 1,
    minHeight: 0,
    padding: 16,
    overscrollBehavior: 'contain',
  },
  center: {
    display: 'flex',
    flexDirection: 'column',
    gap: 9,
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
    textAlign: 'center',
    paddingInline: 20,
    minHeight: 170,
  },
  muted: { fontSize: 12, color: t.mutedForeground },
  bubble: {
    backgroundColor: t.surfaceMuted,
    paddingBlock: 9,
    paddingInline: 13,
    borderRadius: 14,
    marginLeft: 'auto',
    width: 'fit-content',
    maxWidth: '85%',
    marginBottom: 16,
    whiteSpace: 'pre-wrap',
    maxHeight: 260,
    overflowY: 'auto',
  },
  text: { marginBlock: 12 },
  hint: { fontSize: 12, color: t.mutedForeground, whiteSpace: 'pre-wrap' },
  box: {
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.border,
    borderRadius: 12,
    padding: 12,
    marginBlock: 10,
  },
  stack: { display: 'flex', flexDirection: 'column', gap: 10 },
  actions: { display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' },
  composer: {
    flexShrink: 0,
    paddingInline: 10,
    paddingBottom: 14,
    maxHeight: '60%',
    overflowY: 'auto',
  },
  frame: {
    borderRadius: 14,
    backgroundColor: t.input,
    boxShadow: {
      default: `inset 0 0 0 1px ${t.border}`,
      ':focus-within': `inset 0 0 0 1px ${t.foreground}`,
    },
    padding: 8,
  },
  input: {
    fontSize: 13,
    lineHeight: 1.6,
    width: '100%',
    display: 'block',
    fontFamily: 'inherit',
    fieldSizing: 'content',
    minHeight: 48,
    maxHeight: 150,
    padding: 6,
    resize: 'none',
    borderWidth: 0,
    outlineStyle: 'none',
    backgroundColor: 'transparent',
    color: t.foreground,
    flexShrink: 0,
  },
  overlay: { position: 'fixed', insetBlock: 0, right: 0, zIndex: 110, boxShadow: t.elevation3 },
  handle: {
    position: 'absolute',
    insetBlock: 0,
    left: -4,
    width: 8,
    touchAction: 'none',
    cursor: 'col-resize',
    zIndex: 1,
    backgroundColor: { default: 'transparent', ':hover': t.selectedBorder },
  },
  status: { position: 'relative', display: 'inline-flex' },
  dot: { width: 8, height: 8, borderRadius: 8, backgroundColor: t.warning, flexShrink: 0 },
  ping: { position: 'absolute', right: -4, top: -4 },
  ring: {
    position: 'absolute',
    inset: -6,
    borderRadius: 20,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.mutedForeground,
  },
  bar: {
    position: 'fixed',
    bottom: 'calc(12px + env(safe-area-inset-bottom))',
    insetInline: 12,
    zIndex: 109,
    minHeight: 52,
    paddingLeft: 16,
    paddingRight: 8,
    borderRadius: 14,
    boxShadow: t.elevation3,
    backgroundColor: t.surfaceElevated,
    color: t.foreground,
    borderWidth: 1,
    borderColor: t.border,
    borderStyle: 'solid',
    fontSize: 15,
    textAlign: 'start',
    cursor: 'pointer',
  },
  amber: {
    color: t.warningForeground,
    borderColor: t.warning,
    backgroundColor: 'color-mix(in srgb, var(--q-warning) 16%, var(--q-surface))',
  },
  answer: {
    borderRadius: 10,
    color: t.primaryForeground,
    backgroundColor: t.primary,
    paddingInline: 16,
    paddingBlock: 9,
  },
  track: { height: 3, width: 18, borderRadius: 4, backgroundColor: t.border },
  filled: { backgroundColor: t.foreground },
  option: {
    padding: 10,
    borderRadius: 10,
    cursor: 'pointer',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: { default: 'transparent', ':hover': t.surfaceMuted },
  },
  selected: { backgroundColor: t.surfaceMuted },
  other: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: t.border,
    color: t.foreground,
    font: 'inherit',
    minWidth: 0,
    flexGrow: 1,
  },
  badge: {
    paddingInline: 8,
    paddingBlock: 3,
    borderRadius: 6,
    fontSize: 12,
    flexShrink: 0,
    backgroundColor: t.surfaceMuted,
  },
  green: {
    color: t.successForeground,
    backgroundColor: 'color-mix(in srgb, var(--q-success) 12%, var(--q-surface))',
  },
  fx: {
    height: 32,
    width: 32,
    display: 'grid',
    placeItems: 'center',
    borderRadius: 8,
    backgroundColor: t.surfaceMuted,
    flexShrink: 0,
  },
  label: { fontWeight: 500, lineHeight: 1.45 },
  pill: { fontSize: 13, color: t.mutedForeground, paddingBlock: 5, marginTop: 12 },
  trackRow: { paddingInline: 4 },
  tool: { fontSize: 14, color: t.mutedForeground, marginBlock: 14 },
  question: { padding: 12, margin: 0, boxShadow: t.elevation1 },
  link: {
    cursor: 'pointer',
    backgroundColor: 'transparent',
    borderWidth: 0,
    textAlign: 'start',
    paddingBlock: 10,
    color: t.foreground,
    fontSize: 13,
    ':hover': { textDecoration: 'underline' },
  },
  lead: { fontSize: 17, fontWeight: 600, margin: 0 },
  icon: {
    padding: 12,
    display: 'flex',
    borderRadius: 16,
    backgroundColor: t.surfaceMuted,
    marginBottom: 8,
  },
  clip: { whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' },
  warn: { color: t.warningForeground, fontSize: 12 },
  success: { color: t.successForeground },

  contents: { display: 'contents' },
  file: { display: 'none' },
})
const icon = (label: string, node: ReactNode, click: () => void, disabled = false) => (
  <Button
    type="button"
    size="icon-sm"
    variant="ghost"
    title={label}
    aria-label={label}
    onClick={click}
    disabled={disabled}
  >
    {node}
  </Button>
)
const code = 'assistant.conversation'
const fail = () => toast.error(m.failed())
type Message = typeof message.Type
type Reply = (typeof Answer.Type)['answers'][number]
const close = () => updateAssistant({ open: false })
function useNotice() {
  const query = useApiQuery(client)
  return useQuery({
    ...query.llmFeatures.notice.queryOptions({ params: { code } }),
    retry: false,
    refetchInterval: 30000,
  })
}
export function OpenAssistant() {
  const notice = useNotice()
  const { open, activity } = useAssistant()
  if (!notice.data || notice.isError) return null
  return icon(
    m.name(),
    <span {...stylex.props(s.status)}>
      <SparklesIcon size={17} />
      {activity === 'running' ? (
        <span {...stylex.props(s.ring)} />
      ) : activity === 'questions' || activity === 'review' ? (
        <span {...stylex.props(s.dot, s.ping)} />
      ) : null}
    </span>,
    () => updateAssistant({ open: !open }),
  )
}
export default function Panel() {
  const state = useAssistant()
  const notice = useNotice()
  const api = useApi(client)
  const [info, show] = useState(false)
  const phone = useIsBelow(768)
  const overlay = useIsBelow(1200)
  const [width, setWidth] = useState(400)
  const resize = (n: number) => setWidth(Math.round(Math.max(360, Math.min(640, n))))
  useEffect(() => {
    try {
      resize(Number(localStorage.getItem('assistant-width')) || 400)
    } catch {}
  }, [])
  useEffect(() => {
    try {
      localStorage.setItem('assistant-width', String(width))
    } catch {}
  }, [width])
  const waiting = state.activity === 'questions' || state.activity === 'review'

  const available = !!notice.data && !notice.isError
  useEffect(() => {
    updateAssistant({ available, ...(available ? {} : { open: false, review: undefined }) })
    return () => updateAssistant({ available: false })
  }, [available])
  const start = useApiMutation({
    mutationFn: (digest: string) => api.llmFeatures.start({ payload: { code, digest } }),
    onSuccess: () => {
      show(false)
      void notice.refetch()
    },
    onError: () => {
      fail()
      void notice.refetch()
    },
  })
  if (!available || !notice.data) return null
  const ready = notice.data.seen
  return (
    <>
      {phone && !state.open && state.activity && (
        <button
          data-testid="assistant-bar"
          data-state={state.activity}
          type="button"
          {...stylex.props(s.row, s.bar, waiting && s.amber)}
          onClick={() => updateAssistant({ open: true })}
        >
          {waiting ? (
            <span {...stylex.props(s.dot)} />
          ) : state.activity === 'running' ? (
            <Spinner />
          ) : (
            <CheckIcon size={17} {...stylex.props(s.success)} />
          )}
          <span {...stylex.props(s.grow, s.clip)}>{state.progress}</span>
          {waiting ? (
            <span {...stylex.props(s.answer)}>
              {state.activity === 'questions' ? m.answerNow() : m.reviewNow()}
            </span>
          ) : (
            <ChevronUpIcon size={18} />
          )}
        </button>
      )}
      <aside
        style={{ width: phone ? '100%' : overlay ? 400 : width }}
        aria-label={m.name()}
        data-testid="assistant-panel"
        hidden={!state.open}
        {...stylex.props(s.panel, overlay && s.overlay, !state.open && s.file)}
      >
        {!overlay && (
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label={m.resize()}
            aria-valuenow={width}
            aria-valuemin={360}
            aria-valuemax={640}
            {...stylex.props(s.handle)}
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId))
                resize(e.currentTarget.parentElement!.getBoundingClientRect().right - e.clientX)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault()
                resize(width + (e.key === 'ArrowLeft' ? 16 : -16))
              }
            }}
          />
        )}
        {(!ready || info) && (
          <div {...stylex.props(s.row, s.head)}>
            <SparklesIcon size={17} />
            <strong {...stylex.props(s.grow, s.title)}>{m.name()}</strong>
            {icon(m.close(), <XIcon size={17} />, close)}
          </div>
        )}
        {ready && (
          <div {...stylex.props(s.contents, info && s.file)}>
            <Conversation showInfo={() => show(true)} phone={phone} />
          </div>
        )}
        {(!ready || info) && (
          <div {...stylex.props(s.scroll, s.stack)} data-testid="assistant-notice">
            <h2 {...stylex.props(s.lead)}>{m.notice()}</h2>
            {notice.data.conditions.map((c) => (
              <div key={c.key}>{c.label}</div>
            ))}
            <div {...stylex.props(s.warn)}>{notice.data.advice}</div>
            <div {...stylex.props(s.actions)}>
              {!info && (
                <Button variant="outline" onClick={close}>
                  {m.later()}
                </Button>
              )}
              <Button
                disabled={start.isPending}
                onClick={() => (info ? show(false) : start.mutate(notice.data.digest))}
              >
                {info ? m.close() : m.start()}
              </Button>
            </div>
          </div>
        )}
      </aside>
    </>
  )
}

function stepText(step?: { tool: string; subject: string; count: number } | null) {
  if (!step) return m.sending()
  const { subject, count } = step
  switch (step.tool) {
    case 'search_formulas':
      return subject ? m.searchFor({ subject }) : m.search()
    case 'read_formula':
      return subject ? m.readName({ subject }) : m.read()
    case 'trial_formula':
      return count ? m.tryCount({ count }) : m.trial()
    case 'create_formula_draft':
      return subject ? m.createName({ subject }) : m.create()
    case 'propose_formula_change':
      return subject ? m.changeName({ subject }) : m.propose()
    default:
      return m.sending()
  }
}
type Part = {
  type: string
  text?: string
  name?: string
  result?: { choice?: string; note?: string }
  isFailure?: boolean
}
function Words({
  item,
  work,
  review,
}: {
  item: Message
  work: Work
  review: (id: string) => void
}) {
  const progress = work.progress.find((p) => p.messageId === item.id)
  const parts = (item.parts as { content: { content: Part[] }[] }).content.flatMap((x) => x.content)
  const decided = item.status && item.status !== 'pending'
  const display =
    item.role === 'user'
      ? (item.artifact as { text: string; attachment: string | null } | null)
      : null
  return (
    <>
      {parts.map((part, i) => {
        if (part.type === 'text' && part.text)
          return item.role === 'user' ? (
            <div key={i} {...stylex.props(s.bubble)}>
              {display?.text ?? part.text}
              {display?.attachment && (
                <span {...stylex.props(s.row)}>
                  <PaperclipIcon size={13} />
                  {display.attachment}
                </span>
              )}
            </div>
          ) : (
            <Markdown key={i} xstyle={s.text}>
              {part.text}
            </Markdown>
          )
        if (part.type !== 'tool-result' || part.name !== 'ask_user' || part.isFailure) return null
        return (
          <div key={i} {...stylex.props(s.bubble)}>
            {[part.result?.choice, part.result?.note].filter(Boolean).join(' ')}
          </div>
        )
      })}
      {progress?.object && (
        <div {...stylex.props(s.box)} data-testid="assistant-card">
          <div {...stylex.props(s.row)}>
            <span {...stylex.props(s.fx)}>
              <FunctionSquareIcon size={18} />
            </span>
            <span {...stylex.props(s.grow, s.label)}>{progress.object.name}</span>
            <span
              {...stylex.props(
                s.badge,
                (!item.status || item.status === 'applied') && s.green,
                item.status === 'pending' && s.amber,
              )}
            >
              {item.status === 'applied'
                ? m.revision({ version: progress.object.version })
                : item.status === 'declined'
                  ? m.declined()
                  : item.status === 'stale'
                    ? m.stale()
                    : item.status === 'pending'
                      ? m.pending()
                      : m.created()}
            </span>
          </div>
          <UiSlot
            token={changeActions}
            context={{
              object: progress.object,
              artifact: item.artifact,
              status: item.status,
              review: () => review(item.id),
            }}
          />
        </div>
      )}
      {decided && (
        <div data-testid="assistant-decision" {...stylex.props(s.row, s.bubble, s.pill)}>
          {item.status === 'applied' && <CheckIcon size={14} {...stylex.props(s.success)} />}
          {item.status === 'applied'
            ? m.applied()
            : item.status === 'stale'
              ? m.askedRedo()
              : m.declined()}
        </div>
      )}
    </>
  )
}
function Conversation({ phone, showInfo }: { phone: boolean; showInfo: () => void }) {
  const state = useAssistant()
  const storageKey = 'assistant:' + useManifest().identity
  const [id, select] = useState('')
  const [ready, init] = useState(false)
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey)
      if (saved) {
        select(saved)
        updateAssistant({ open: sessionStorage.getItem(storageKey + ':min') !== 'true' })
      }
    } catch {}
    init(true)
  }, [storageKey])
  useEffect(() => {
    if (ready)
      try {
        if ((state.open || phone) && id) {
          sessionStorage.setItem(storageKey, id)
          sessionStorage.setItem(storageKey + ':min', String(!state.open))
        } else {
          sessionStorage.removeItem(storageKey)
          sessionStorage.removeItem(storageKey + ':min')
        }
      } catch {}
  }, [state.open, id, ready, storageKey, phone])
  const api = useApi(client).assistant
  const q = useApiQuery(client).assistant
  const cache = useQueryClient()
  const run = useRunApi()
  const [listing, list] = useState(false)
  const [work, showWork] = useState(false)
  const [index, move] = useState(0)
  const [outbox, queue] = useState<{ revision: number; text: string } | null>(null)

  const [text, edit] = useState('')
  const [refs, refer] = useState<NonNullable<typeof state.request>['sources']>([])
  const [file, attach] = useState<File>()
  const [answers, reply] = useState<Record<string, Reply>>({})
  const [removing, remove] = useState<string>()
  const [full, setFull] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const busy = useRef(false)
  const history = useInfiniteQuery({
    queryKey: [...q.listConversations.key({ query: {} }), 'history'],
    enabled: listing,
    queryFn: ({ pageParam }) =>
      run(api.listConversations({ query: pageParam ? { cursor: pageParam } : {} })),
    ...cursorPages,
  })
  const fetchAll = async () => {
    const first = await run(api.getConversation({ params: { id }, query: {} }))
    const messages = [...first.messages]
    let after = first.next
    while (after !== null) {
      const page = await run(
        api.getConversation({ params: { id }, query: { after: String(after) } }),
      )
      messages.push(...page.messages)
      after = page.next
    }
    return { ...first, messages }
  }
  const detail = useQuery({
    queryKey: [...q.key(), 'thread', id],
    queryFn: fetchAll,
    enabled: !!id,
    retry: false,
    refetchInterval: (x) => (x.state.data?.turn?.status === 'running' ? 850 : false),
  })
  const view = detail.data
  const running = view?.turn?.status === 'running'
  const pending = view?.work.pending ?? []
  const revision = view?.conversation.revision ?? 0
  const refresh = () => cache.invalidateQueries({ queryKey: q.key() })
  const clear = () => {
    edit('')
    attach(undefined)
    reply({})
    move(0)
    showWork(false)
    refer([])
    setFull(false)
  }
  const switchTo = (next: string) => {
    if (
      (text || file || refs.length || Object.keys(answers).length) &&
      !window.confirm(m.startOver())
    )
      return
    clear()
    key.current = ''
    queue(null)
    select(next)
    list(false)
  }
  useEffect(() => {
    if (state.request) {
      showWork(false)
      if ((text.trim() || file || refs.length) && !window.confirm(m.startOver())) {
        updateAssistant({ request: undefined })
        return
      }
      attach(undefined)
      list(false)
      edit(state.request.text)
      refer(state.request.sources)
      updateAssistant({ request: undefined })
    }
  }, [state.request, text, file, refs])
  useEffect(() => {
    if (state.open && !listing) input.current?.focus()
  }, [state.open, listing, id])
  useEffect(() => {
    const el = scroll.current
    if (el) el.scrollTop = el.scrollHeight
  }, [revision, id, listing, state.open])
  type Decision = { id: string; messageId: string; status: 'applied' | 'declined' | 'stale' }
  const [undelivered, retain] = useState<Decision>()
  const report = useApiMutation({
    mutationFn: (payload: Decision) =>
      api.reportProposal({
        params: { id: payload.id },
        payload: { messageId: payload.messageId, status: payload.status },
      }),
    onError: (_error, data) => {
      retain(data)
      fail()
    },
    onSuccess: () => retain(undefined),
    onSettled: refresh,
  })
  const review = (messageId: string) => {
    const object = view?.work.progress.find((x) => x.messageId === messageId)?.object
    const artifact = view?.messages.find((x) => x.id === messageId)?.artifact
    if (object && artifact)
      updateAssistant({
        review: {
          conversationId: id,
          object,
          artifact,
          report: (status) => report.mutate({ id, messageId, status }),
        },
        open: !window.matchMedia('(max-width: 1199px)').matches,
      })
  }
  const cancel = useApiMutation({
    mutationFn: (turnId: string) => api.cancelTurn({ params: { id }, payload: { turnId } }),
    onError: fail,
    onSettled: refresh,
  })
  const erase = useApiMutation({
    mutationFn: (id: string) => api.removeConversation({ params: { id } }),
    onSuccess: (result) => {
      if (id === result.id) {
        clear()
        select('')
      }
      remove(undefined)
    },
    onError: fail,
    onSettled: refresh,
  })
  const carry = useApiMutation({
    mutationFn: () => api.createConversation({ payload: { carryFrom: id } }),
    onSuccess: (result) => {
      select(result.id)
      setFull(false)
    },
    onError: fail,
    onSettled: refresh,
  })
  const key = useRef('')
  const send = useApiMutation<
    { id: string },
    import('../errors.ts').AssistantRefused | import('../errors.ts').ConversationFull,
    void
  >({
    mutationFn: async () => {
      let target = id
      if (!target) {
        target = (await run(api.createConversation({ payload: {} }))).id
        select(target)
      }
      const params = { id: target }
      key.current ||= crypto.randomUUID()
      const request = { revision, key: key.current }
      if (pending.length)
        return run(
          api.answerQuestions({
            params,
            payload: { ...request, answers: pending.map((p) => answers[p.callId]!) },
          }),
        )
      let attachmentId: string | undefined
      if (file) {
        const ticket = await run(
          api.prepareText({ payload: { filename: file.name, size: file.size } }),
        )
        await upload(ticket, file, {})
        attachmentId = (await run(api.completeText({ params: { id: ticket.reservationId } }))).id
      }
      return run(
        api.sendMessage({
          params,
          payload: {
            ...request,
            text,
            ...(attachmentId ? { attachmentId } : {}),
            ...(state.location ? { location: state.location } : {}),
            sources: refs,
          },
        }),
      )
    },
    onSuccess: () => {
      key.current = ''
      clear()
    },
    onError: (error: unknown) => {
      queue(null)
      if ((error as { _tag?: string })?._tag === 'ASSISTANT_CONVERSATION_FULL') setFull(true)
      else fail()
    },
    onSettled: () => {
      busy.current = false
      return refresh()
    },
  })
  const posting = !!outbox && revision <= outbox.revision
  const processing = running || posting
  const reviewing = view?.turn?.status === 'review'
  const locked = send.isPending || processing || reviewing || (!!id && !view)
  const activity = processing
    ? 'running'
    : pending.length
      ? 'questions'
      : reviewing
        ? 'review'
        : view?.turn?.status === 'interrupted'
          ? 'interrupted'
          : view?.turn
            ? 'done'
            : undefined
  const progress = processing
    ? stepText(view?.turn?.current)
    : activity === 'questions'
      ? m.waiting()
      : reviewing
        ? m.needsReview()
        : activity === 'interrupted'
          ? m.interrupted()
          : m.done()
  useEffect(() => {
    updateAssistant({ activity, progress })
  }, [activity, progress])
  useEffect(() => () => updateAssistant({ activity: undefined, progress: undefined }), [])
  useEffect(() => {
    if (outbox && !posting) queue(null)
  }, [posting, outbox])
  useEffect(() => {
    const el = scroll.current
    if (el) el.scrollTop = el.scrollHeight
  }, [processing, progress, posting])
  const position = Math.min(index, pending.length - 1)
  const question = pending[position]
  const selected = question && answers[question.callId]
  const canAdvance = selected?.option !== undefined || !!selected?.text?.trim()
  const last = position === pending.length - 1
  const heading = view?.conversation.title || m.newChat()

  const valid = pending.length
    ? pending.every((p) => {
        const a = answers[p.callId]
        return a?.option !== undefined || (p.allowText && a?.text?.trim())
      })
    : !!text.trim() || !!file
  const submit = () => {
    if (locked || !valid || busy.current) return
    busy.current = true
    queue({
      revision,
      text: pending.length
        ? pending
            .map((p) => {
              const r = answers[p.callId]!
              return r.option === undefined ? r.text : p.options[r.option]
            })
            .join('\n')
        : text || file?.name || '',
    })
    send.mutate()
  }
  const limit = full || view?.turn?.errorCode === 'ASSISTANT_CONVERSATION_FULL'
  return (
    <>
      <div {...stylex.props(s.row, s.head)}>
        {phone && icon(m.minimize(), <ChevronLeftIcon size={20} />, close)}
        <button
          type="button"
          aria-label={m.history()}
          title={heading}
          aria-expanded={listing}
          {...stylex.props(s.row, s.link, s.title, s.grow)}
          onClick={() => {
            list(!listing)
            showWork(false)
          }}
        >
          <span {...stylex.props(s.clip)}>{heading}</span>
          <ChevronDownIcon size={14} />
        </button>
        {icon(m.newChat(), <PlusIcon size={18} />, () => switchTo(''), send.isPending)}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label={m.menu()}>
              <EllipsisIcon size={18} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              disabled={!view}
              onSelect={() => {
                showWork(!work)
                list(false)
              }}
            >
              {work ? m.backChat() : m.work()}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={showInfo}>{m.info()}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {!phone && icon(m.close(), <XIcon size={18} />, close)}
      </div>
      {view && work ? (
        <div {...stylex.props(s.scroll)}>
          <Button size="sm" variant="ghost" onClick={() => showWork(false)}>
            <ChevronLeftIcon />
            {m.backChat()}
          </Button>
          <div {...stylex.props(s.box)}>
            {view.work.goal && <strong>{view.work.goal}</strong>}
            {view.work.sources.map((x, i) => (
              <div key={i}>
                {x.name} {x.position}
              </div>
            ))}
            {view.work.decisions.map((x, i) => (
              <p key={i}>
                {x.statement}　{x.evidence}
              </p>
            ))}
            {view.work.progress.map((x) => (
              <div key={x.messageId}>
                {x.object?.name}　{!x.status && m.created()}
                {x.status &&
                  {
                    pending: m.pending,
                    applied: m.applied,
                    declined: m.declined,
                    stale: m.stale,
                  }[x.status]()}
              </div>
            ))}
          </div>
        </div>
      ) : listing ? (
        <div {...stylex.props(s.scroll)}>
          {history.data?.pages
            .flatMap((p) => p.items)
            .map((x) => (
              <div key={x.id} {...stylex.props(s.row)}>
                <button
                  type="button"
                  {...stylex.props(s.link, s.grow, s.clip)}
                  onClick={() => switchTo(x.id)}
                >
                  {x.title || m.newChat()}
                </button>
                {icon(m.erase(), <Trash2Icon size={14} />, () => remove(x.id))}
              </div>
            ))}
          {history.data?.pages[0]?.items.length === 0 && m.emptyHistory()}
          {history.hasNextPage && (
            <Button variant="ghost" onClick={() => void history.fetchNextPage()}>
              {m.more()}
            </Button>
          )}
          <ConfirmDialog
            open={!!removing}
            title={m.erase()}
            description={m.confirmDelete()}
            confirmLabel={m.erase()}
            cancelLabel={m.cancel()}
            pending={erase.isPending}
            tone="destructive"
            onConfirm={() => erase.mutate(removing!)}
            onCancel={() => remove(undefined)}
          />
        </div>
      ) : (
        <>
          <div ref={scroll} {...stylex.props(s.scroll)}>
            {!id && !posting ? (
              <div {...stylex.props(s.center)}>
                <div {...stylex.props(s.icon)}>
                  <SparklesIcon size={24} />
                </div>
                <h2 {...stylex.props(s.lead)}>{m.blank()}</h2>
                <span {...stylex.props(s.muted)}>{m.intro()}</span>
              </div>
            ) : detail.isError ? (
              <Button variant="outline" onClick={() => void detail.refetch()}>
                {m.retry()}
              </Button>
            ) : (
              view && (
                <>
                  {view.messages.map((x) => (
                    <Words key={x.id} item={x} work={view.work} review={review} />
                  ))}

                  {view.turn?.stepLimit && <div {...stylex.props(s.hint)}>{m.steps()}</div>}
                  {view.turn?.status === 'interrupted' && !limit && (
                    <div {...stylex.props(s.warn)}>
                      {view.turn.errorCode === 'run-budget' ? m.budget() : m.interrupted()}
                    </div>
                  )}
                  {limit && (
                    <>
                      <p>{m.full()}</p>
                      <Button onClick={() => carry.mutate()} disabled={carry.isPending}>
                        {m.carry()}
                      </Button>
                    </>
                  )}
                </>
              )
            )}
            {posting && <div {...stylex.props(s.bubble)}>{outbox.text}</div>}
            {undelivered?.id === id && reviewing && (
              <Button
                size="sm"
                variant="outline"
                disabled={report.isPending}
                onClick={() => report.mutate(undelivered)}
              >
                {m.retryReport()}
              </Button>
            )}
            {processing && (
              <div data-testid="assistant-current" {...stylex.props(s.row, s.tool)}>
                <Spinner />
                <span {...stylex.props(s.grow, s.clip)}>{progress}</span>
              </div>
            )}
          </div>
          <div key={position} {...stylex.props(s.composer)}>
            {question && !processing ? (
              <div {...stylex.props(s.box, s.stack, s.question)} data-testid="assistant-questions">
                <div {...stylex.props(s.row, s.trackRow)}>
                  {pending.map((p, i) => (
                    <span key={p.callId} {...stylex.props(s.track, i <= position && s.filled)} />
                  ))}
                  <span {...stylex.props(s.grow)} />
                  <span {...stylex.props(s.muted)}>
                    {position + 1} / {pending.length}
                  </span>
                </div>
                <strong {...stylex.props(s.trackRow)}>{question.question}</strong>
                <RadioGroup
                  key={question.callId}
                  aria-label={question.question}
                  value={
                    selected === undefined
                      ? ''
                      : selected.option === undefined
                        ? 'other'
                        : String(selected.option)
                  }
                  onValueChange={(v) =>
                    reply((old) => ({
                      ...old,
                      [question.callId]: {
                        callId: question.callId,
                        ...(v === 'other' ? { text: '' } : { option: Number(v) }),
                      },
                    }))
                  }
                >
                  {question.options.map((option, i) => (
                    <label
                      key={i}
                      {...stylex.props(s.row, s.option, selected?.option === i && s.selected)}
                    >
                      <RadioGroupItem value={String(i)} />
                      <span>{option}</span>
                    </label>
                  ))}
                  {question.allowText && (
                    <div {...stylex.props(s.row, s.option)}>
                      <RadioGroupItem value="other" aria-label={m.custom()} />
                      <input
                        aria-label={question.question}
                        placeholder={m.custom()}
                        maxLength={4000}
                        {...stylex.props(s.other)}
                        value={selected?.text ?? ''}
                        onFocus={() => {
                          if (selected?.option !== undefined)
                            reply((old) => ({
                              ...old,
                              [question.callId]: { callId: question.callId, text: '' },
                            }))
                        }}
                        onChange={(e) => {
                          const text = e.currentTarget.value
                          reply((old) => ({
                            ...old,
                            [question.callId]: { callId: question.callId, text },
                          }))
                        }}
                      />
                    </div>
                  )}
                </RadioGroup>
                <div {...stylex.props(s.actions)}>
                  <Button
                    variant="ghost"
                    disabled={position === 0 || locked}
                    onClick={() => move(position - 1)}
                  >
                    {m.previous()}
                  </Button>
                  <Button
                    disabled={locked || !canAdvance || (last && !valid)}
                    onClick={() => (last ? submit() : move(position + 1))}
                  >
                    {last ? m.answers() : m.next()}
                  </Button>
                </div>
              </div>
            ) : (
              <div {...stylex.props(s.frame)}>
                {refs.map((x) => (
                  <div key={x.id} {...stylex.props(s.row)}>
                    {x.name}
                    {icon(m.remove(), <XIcon />, () => refer(refs.filter((y) => y !== x)))}
                  </div>
                ))}
                {file && (
                  <div {...stylex.props(s.row)}>
                    {file.name}
                    {icon(m.remove(), <XIcon />, () => attach(undefined))}
                  </div>
                )}
                <textarea
                  data-testid="assistant-input"
                  ref={input}
                  {...stylex.props(s.input)}
                  rows={2}
                  aria-label={m.prompt()}
                  placeholder={reviewing ? m.needsReview() : id ? m.reply() : m.prompt()}
                  maxLength={65536}
                  value={posting ? '' : text}
                  disabled={!!locked}
                  onChange={(e) => edit(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter' &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing &&
                      e.keyCode !== 229
                    ) {
                      e.preventDefault()
                      submit()
                    }
                  }}
                />
                <div {...stylex.props(s.row)}>
                  <input
                    ref={fileInput}
                    type="file"
                    accept="text/plain,.txt,.md"
                    {...stylex.props(s.file)}
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (f) {
                        if (f.size > 131072 || !f.size) return toast.error(m.invalidFile())
                        attach(f)
                      }
                    }}
                  />
                  {icon(
                    m.upload(),
                    <PaperclipIcon size={16} />,
                    () => fileInput.current?.click(),
                    !!locked,
                  )}
                  <span {...stylex.props(s.grow)} />
                  {processing ? (
                    <Button
                      size="icon-sm"
                      aria-label={m.stop()}
                      disabled={!running || cancel.isPending}
                      onClick={() => {
                        if (view?.turn) cancel.mutate(view.turn.id)
                      }}
                    >
                      <SquareIcon size={11} fill="currentColor" />
                    </Button>
                  ) : (
                    <Button
                      size="icon-sm"
                      aria-label={m.send()}
                      data-testid="assistant-send"
                      disabled={!!locked || !valid}
                      onClick={submit}
                    >
                      <ArrowUpIcon />
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </>
  )
}
