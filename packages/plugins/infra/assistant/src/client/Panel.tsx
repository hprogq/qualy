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
import { Markdown } from '@qualy/ui/markdown'
import { toast } from '@qualy/ui/toast'
import { RadioGroup, RadioGroupItem } from '@qualy/ui/radio-group'
import {
  SparklesIcon,
  HistoryIcon,
  SquarePenIcon,
  XIcon,
  PaperclipIcon,
  ArrowUpIcon,
  SquareIcon,
  InfoIcon,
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
    width: { default: 'clamp(360px, 26vw, 460px)', '@media (max-width: 960px)': '100%' },
    position: { default: 'relative', '@media (max-width: 960px)': 'fixed' },
    inset: 0,
    zIndex: { default: 1, '@media (max-width: 960px)': 110 },
    height: '100dvh',
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    borderLeftStyle: 'solid',
    borderLeftWidth: 1,
    borderLeftColor: t.border,
    backgroundColor: t.surface,
    color: t.foreground,
    fontSize: 13,
    lineHeight: 1.65,
    overflowWrap: 'anywhere',
  },
  head: {
    height: 54,
    borderBottomStyle: 'solid',
    borderBottomWidth: 1,
    borderBottomColor: t.border,
    paddingInline: 14,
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
    maxWidth: '92%',
    marginBlock: 16,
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
    paddingInline: 14,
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
    minHeight: 60,
    maxHeight: 150,
    padding: 6,
    resize: 'none',
    borderWidth: 0,
    outlineStyle: 'none',
    backgroundColor: 'transparent',
    color: t.foreground,
    flexShrink: 0,
  },
  note: {
    minHeight: 48,
    backgroundColor: t.surfaceMuted,
    borderRadius: 6,
    outlineStyle: { default: 'none', ':focus-visible': 'auto' },
  },
  summary: { cursor: 'pointer', fontSize: 12, color: t.mutedForeground, paddingBlock: 5 },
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
  data: { maxHeight: 170, overflow: 'auto', whiteSpace: 'pre-wrap', fontSize: 11 },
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
  const { open } = useAssistant()
  if (!notice.data || notice.isError) return null
  return icon(m.name(), <SparklesIcon size={17} />, () => updateAssistant({ open: !open }))
}
export default function Panel() {
  const state = useAssistant()
  const notice = useNotice()
  const api = useApi(client)
  const [info, show] = useState(false)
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
    <aside
      aria-label={m.name()}
      data-testid="assistant-panel"
      hidden={!state.open}
      {...stylex.props(s.panel, !state.open && s.file)}
    >
      <div {...stylex.props(s.row, s.head)}>
        <SparklesIcon size={17} />
        <strong {...stylex.props(s.grow, s.title)}>{m.name()}</strong>
        {notice.data.seen && icon(m.info(), <InfoIcon size={16} />, () => show(!info))}
        {icon(m.close(), <XIcon size={17} />, close)}
      </div>
      {ready && (
        <div {...stylex.props(s.contents, info && s.file)}>
          <Conversation />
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
  )
}

const labels: Record<string, () => string> = {
  search_formulas: m.search,
  read_formula: m.read,
  trial_formula: m.trial,
  create_formula_draft: m.create,
  propose_formula_change: m.propose,
  record_decision: m.record,
  set_goal: m.goal,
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
  const trial = (item.artifact as { trial?: { passed: number } } | null)?.trial
  return (
    <>
      {parts.map((part, i) => {
        if (part.type === 'text' && part.text)
          return item.role === 'user' ? (
            <div key={i} {...stylex.props(s.bubble)}>
              {part.text}
            </div>
          ) : (
            <Markdown key={i} xstyle={s.text}>
              {part.text}
            </Markdown>
          )
        if (part.type !== 'tool-result') return null
        if (part.name === 'ask_user')
          return (
            <div key={i} {...stylex.props(s.bubble)}>
              {[part.result?.choice, part.result?.note].filter(Boolean).join(' ')}
            </div>
          )
        return (
          <details key={i} data-testid="assistant-step">
            <summary {...stylex.props(s.summary)}>
              {Object.hasOwn(labels, part.name ?? '') ? labels[part.name!]!() : m.otherTool()}　
              {part.isFailure ? m.bad() : m.ok()}
            </summary>
            <pre {...stylex.props(s.data)}>{JSON.stringify(part.result, null, 2)}</pre>
          </details>
        )
      })}
      {progress?.object && (
        <div {...stylex.props(s.box, s.stack)} data-testid="assistant-card">
          <div {...stylex.props(s.row)}>
            <strong {...stylex.props(s.grow)}>{progress.object.name}</strong>
            <span {...stylex.props(s.muted)}>
              {item.status
                ? { applied: m.applied, declined: m.declined, pending: m.pending, stale: m.stale }[
                    item.status
                  ]()
                : m.created()}
            </span>
          </div>

          {progress.object.version && (
            <div {...stylex.props(s.muted)}>{m.revision({ version: progress.object.version })}</div>
          )}
          {trial && (
            <div {...stylex.props(s.row, s.success)}>
              <CheckIcon size={14} />
              {m.tried({ count: trial.passed })}
            </div>
          )}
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
    </>
  )
}
function Conversation() {
  const state = useAssistant()
  const storageKey = 'assistant:' + useManifest().identity
  const [id, select] = useState('')
  const [ready, init] = useState(false)
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey)
      if (saved) {
        select(saved)
        updateAssistant({ open: true })
      }
    } catch {}
    init(true)
  }, [storageKey])
  useEffect(() => {
    if (ready)
      try {
        if (state.open && id) sessionStorage.setItem(storageKey, id)
        else sessionStorage.removeItem(storageKey)
      } catch {}
  }, [state.open, id, ready, storageKey])
  const api = useApi(client).assistant
  const q = useApiQuery(client).assistant
  const cache = useQueryClient()
  const run = useRunApi()
  const [listing, list] = useState(false)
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
    select(next)
    list(false)
  }
  useEffect(() => {
    if (state.request) {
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
  const report = useApiMutation({
    mutationFn: (payload: {
      id: string
      messageId: string
      status: 'applied' | 'declined' | 'stale'
    }) =>
      api.reportProposal({
        params: { id: payload.id },
        payload: { messageId: payload.messageId, status: payload.status },
      }),
    onError: fail,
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
        open: !window.matchMedia('(max-width: 960px)').matches,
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
      if ((error as { _tag?: string })?._tag === 'ASSISTANT_CONVERSATION_FULL') setFull(true)
      else fail()
    },
    onSettled: () => {
      busy.current = false
      return refresh()
    },
  })
  const locked = send.isPending || running || (!!id && !view)
  const valid = pending.length
    ? pending.every((p) => {
        const a = answers[p.callId]
        return a?.option !== undefined || (p.allowText && a?.text?.trim())
      })
    : !!text.trim() || !!file
  const submit = () => {
    if (locked || !valid || busy.current) return
    busy.current = true
    send.mutate()
  }
  const limit = full || view?.turn?.errorCode === 'ASSISTANT_CONVERSATION_FULL'
  return (
    <>
      <div {...stylex.props(s.row, s.head)}>
        <Button size="sm" variant={listing ? 'secondary' : 'ghost'} onClick={() => list(!listing)}>
          <HistoryIcon />
          {m.history()}
        </Button>
        <span {...stylex.props(s.grow)} />
        <Button size="sm" variant="ghost" disabled={send.isPending} onClick={() => switchTo('')}>
          <SquarePenIcon />
          {m.newChat()}
        </Button>
      </div>
      {listing ? (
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
            {!id ? (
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
                  {running && (
                    <div role="status" {...stylex.props(s.muted)}>
                      {m.sending()}
                    </div>
                  )}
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
          </div>
          <div {...stylex.props(s.composer)}>
            {view && (
              <details>
                <summary {...stylex.props(s.summary)}>{m.work()}</summary>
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
              </details>
            )}
            {pending.length > 0 ? (
              <div {...stylex.props(s.box, s.stack)} data-testid="assistant-questions">
                <strong>{m.question()}</strong>
                {pending.map((p) => {
                  const selection = answers[p.callId]
                  const update = (fields: Partial<Reply>) =>
                    reply((old) => ({
                      ...old,
                      [p.callId]: { callId: p.callId, ...old[p.callId], ...fields },
                    }))
                  return (
                    <div key={p.callId} {...stylex.props(s.stack)}>
                      <strong>{p.question}</strong>
                      <RadioGroup
                        value={selection?.option === undefined ? '' : String(selection.option)}
                        onValueChange={(v) => update({ option: Number(v) })}
                      >
                        {p.options.map((label, i) => (
                          <label key={i} {...stylex.props(s.row)}>
                            <RadioGroupItem value={String(i)} />
                            {label}
                          </label>
                        ))}
                      </RadioGroup>
                      <textarea
                        {...stylex.props(s.input, s.note)}
                        aria-label={p.question}
                        placeholder={p.allowText ? m.custom() : m.extra()}
                        maxLength={4000}
                        value={selection?.text ?? ''}
                        onChange={(e) => update({ text: e.currentTarget.value })}
                      />
                    </div>
                  )
                })}
                <Button disabled={!!locked || !valid} onClick={submit}>
                  {m.answers()}
                </Button>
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
                  placeholder={running ? m.sending() : m.prompt()}
                  maxLength={65536}
                  value={text}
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
                  {running ? (
                    icon(m.stop(), <SquareIcon />, () => {
                      if (view.turn) cancel.mutate(view.turn.id)
                    })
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
