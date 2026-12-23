import { useEffect, useRef, useState } from 'react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog } from '@qualy/ui/admin'
import { toast } from '@qualy/ui/toast'
import { upload } from '@qualy/plugin-storage/client'
import {
  cursorPages,
  updateAssistant,
  useApi,
  useApiMutation,
  useApiQuery,
  useAssistant,
  useHydrating,
  useRunApi,
  type AssistantReference,
} from '@qualy/web-runtime'
import * as m from '#messages'
import type { Answer } from '../api.ts'
import type { AssistantRefused, ConversationFull, SensitiveInput } from '../errors.ts'
import { client } from './api.ts'
import { Composer, unsendable, useDraft } from './Composer.tsx'
import { fail } from './controls.tsx'
import { historyKey } from './dock.ts'
import { dockIn, keep } from './dock-state.ts'
import { BackHead, Head } from './Head.tsx'
import { History } from './History.tsx'
import { Overview } from './Overview.tsx'
import { useQuiz } from './Questions.tsx'
import { Thread, type Outbox } from './Thread.tsx'
import { useThread } from './use-thread.ts'
import { stepText } from './Timeline.tsx'

// what one send carries, taken from the composer when it is sent
type Sending = {
  readonly text: string
  readonly files: readonly File[]
  readonly refs: readonly AssistantReference[]
  readonly answers?: (typeof Answer.Type)['answers']
}
type Failure = AssistantRefused | ConversationFull | SensitiveInput
/** what a message says, to tell whether it has been touched since */
const contentOf = (text: string, files: readonly File[]) =>
  JSON.stringify([text, files.map((f) => [f.name, f.size, f.lastModified])])

export function Conversation({ phone, showInfo }: { phone: boolean; showInfo: () => void }) {
  const state = useAssistant()
  const cache = useQueryClient()
  const hydrating = useHydrating()
  // the conversation the reader left open, which the server has already read
  const [id, select] = useState(() => dockIn(cache).conversation ?? '')
  const api = useApi(client).assistant
  const q = useApiQuery(client).assistant
  const run = useRunApi()
  const [listing, list] = useState(false)
  const [work, showWork] = useState(false)
  const [outbox, queue] = useState<Outbox | null>(null)
  const draft = useDraft()
  const { text, edit, refs, refer, files, attach } = draft
  const [full, setFull] = useState(false)
  // what the last message was stopped for, and what it said then
  const [stopped, stop] = useState<{
    readonly found: SensitiveInput['found']
    readonly content: string
  }>()
  const input = useRef<HTMLTextAreaElement>(null)
  const busy = useRef(false)
  const history = useInfiniteQuery({
    queryKey: historyKey,
    // the first page also says who is asking, for the greeting
    enabled: true,
    queryFn: ({ pageParam }) =>
      run(api.listConversations({ query: pageParam ? { cursor: pageParam } : {} })),
    ...cursorPages,
  })
  const detail = useThread(id)
  const view = detail.data
  // Something the assistant made shows on the pages that list it without a
  // reload: what is on screen outside the panel is read again.
  const made = view?.work.progress.length ?? 0
  const seen = useRef<{ id: string; made: number } | null>(null)
  useEffect(() => {
    const was = seen.current
    seen.current = { id, made }
    if (was?.id === id && made > was.made)
      void cache.invalidateQueries({ predicate: (x) => x.queryKey[0] !== 'assistant' })
  }, [id, made, cache])
  const running = view?.turn?.status === 'running'
  const pending = view?.work.pending ?? []
  const revision = view?.conversation.revision ?? 0
  const quiz = useQuiz(pending)
  const refresh = () => cache.invalidateQueries({ queryKey: q.key() })
  const clear = () => {
    edit('')
    attach([])
    quiz.reset()
    showWork(false)
    refer([])
    setFull(false)
  }
  // Unsent words are asked about in the panel itself before anything
  // replaces them; nothing else - a page changing beside it - can.
  const [discarding, confirmDiscard] = useState<(() => void) | null>(null)
  const unsent = !!text.trim() || files.length > 0 || quiz.touched
  const guard = (go: () => void) => (unsent ? confirmDiscard(() => go) : go())
  const switchTo = (next: string) =>
    guard(() => {
      clear()
      key.current = ''
      queue(null)
      select(next)
      list(false)
    })
  // a page's request is taken once, when it arrives, and is the reader's to
  // finish: the input has the focus, with the caret after the words
  const [asked, ask] = useState(0)
  const taken = useRef<typeof state.request>(undefined)
  useEffect(() => {
    const request = state.request
    if (!request || taken.current === request) return
    taken.current = request
    updateAssistant({ request: undefined })
    guard(() => {
      showWork(false)
      attach([])
      list(false)
      edit(request.text)
      refer(request.sources)
      ask((n) => n + 1)
    })
  })
  useEffect(() => {
    if (state.open && !listing) input.current?.focus()
  }, [state.open, listing, id])
  useEffect(() => {
    const el = input.current
    if (!asked || !el) return
    const settle = () => {
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }
    // behind the question about unsent words the page takes no focus until
    // that dialog has left the screen
    const behind = el.closest('[inert]')
    if (!behind) {
      settle()
      return
    }
    const watch = new MutationObserver(() => {
      if (behind.hasAttribute('inert')) return
      watch.disconnect()
      settle()
    })
    watch.observe(behind, { attributeFilter: ['inert'] })
    return () => watch.disconnect()
  }, [asked])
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
  const send = useApiMutation<{ id: string }, Failure, Sending>({
    mutationFn: async (draft: Sending) => {
      let target = id
      if (!target) {
        target = (await run(api.createConversation({ payload: {} }))).id
        select(target)
      }
      const params = { id: target }
      key.current ||= crypto.randomUUID()
      const request = { revision, key: key.current }
      if (draft.answers)
        return run(api.answerQuestions({ params, payload: { ...request, answers: draft.answers } }))
      // each file its own upload, one after another, so a failure names one
      const attachmentIds: string[] = []
      for (const f of draft.files) {
        const ticket = await run(api.prepareText({ payload: { filename: f.name, size: f.size } }))
        await upload(ticket, f, {})
        attachmentIds.push(
          (await run(api.completeText({ params: { id: ticket.reservationId } }))).id,
        )
      }
      return run(
        api.sendMessage({
          params,
          payload: {
            ...request,
            text: draft.text,
            ...(attachmentIds.length ? { attachmentIds } : {}),
            ...(state.location ? { location: state.location } : {}),
            sources: draft.refs,
          },
        }),
      )
    },
    onSuccess: (_, draft) => {
      key.current = ''
      if (draft.answers) quiz.reset()
    },
    onError: (error, draft) => {
      queue(null)
      const refusal = error as Failure
      // what was sent comes back, unless something new was written meanwhile
      if (!draft.answers) {
        edit((now) => now || draft.text)
        attach((now) => (now.length ? now : draft.files))
        refer((now) => (now.length ? now : draft.refs))
      }
      if (refusal._tag === 'ASSISTANT_CONVERSATION_FULL') setFull(true)
      else if (refusal._tag === 'ASSISTANT_SENSITIVE_INPUT') {
        const { found } = refusal
        const content = draft.answers ? quiz.content : contentOf(draft.text, draft.files)
        stop({ found, content })
        // with something new in its place there is nothing left to point at
        if (!draft.answers && (text || files.length) && found[0]) toast.error(unsendable(found[0]))
      } else fail()
    },
    onSettled: () => {
      busy.current = false
      return refresh()
    },
  })
  const posting = !!outbox && revision <= outbox.revision
  const processing = running || posting
  // a draft the assistant would create, waiting for the reader's word
  const creating = view?.work.pendingCreation ?? null
  // an ability it would use, waiting for the same
  const permitting = view?.work.pendingCapability ?? null
  const reviewing = view?.turn?.status === 'review' && !creating
  const locked =
    send.isPending || processing || reviewing || !!creating || !!permitting || (!!id && !view)
  const activity = processing
    ? 'running'
    : pending.length
      ? 'questions'
      : reviewing || creating || permitting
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
      : permitting
        ? m.needsPermit({ name: permitting.name })
        : creating
          ? m.needsCreate()
          : reviewing
            ? m.needsReview()
            : activity === 'interrupted'
              ? m.interrupted()
              : m.done()
  useEffect(() => {
    updateAssistant({ activity, progress })
  }, [activity, progress])
  // This document never loses the conversation, whichever shell draws the
  // panel. The next one starts anew after a panel put away, unless there is
  // something to come back to: a turn that has not finished, whose key goes
  // on saying so, or a phone, where the panel is put away to see the page.
  const resume =
    state.open ||
    phone ||
    detail.isLoading ||
    activity === 'running' ||
    activity === 'questions' ||
    activity === 'review'
  useEffect(() => {
    if (!hydrating) keep(cache, { conversation: id || undefined, resume })
  }, [hydrating, resume, id, cache])
  useEffect(() => () => updateAssistant({ activity: undefined, progress: undefined }), [])
  useEffect(() => {
    if (outbox && !posting) queue(null)
  }, [posting, outbox])
  // Questions the reader put aside to write their own message instead; the
  // set is named by its calls, so a new set of questions asks again.
  const pendingKey = pending.map((p) => p.callId).join(',')
  const [skipped, skip] = useState('')
  const answering = pending.length > 0 && skipped !== pendingKey
  const asking = !!quiz.question && !processing && answering
  const stoppedFor =
    stopped?.content === (asking ? quiz.content : contentOf(text, files)) ? stopped.found : []
  // what rises from the top of the composer: the draft to confirm, or the questions
  const tray = asking ? pendingKey : null
  const displayName = history.data?.pages[0]?.displayName
  const rename = useApiMutation({
    mutationFn: (input: { id: string; revision: number; title: string }) =>
      api.renameConversation({
        params: { id: input.id },
        payload: { revision: input.revision, title: input.title },
      }),
    onError: fail,
    onSettled: refresh,
  })
  const resolve = useApiMutation({
    mutationFn: (decision: 'create' | 'decline') =>
      api.resolveCreation({
        params: { id },
        payload: { messageId: creating!.messageId, decision },
      }),
    onError: fail,
    onSettled: refresh,
  })
  const permit = useApiMutation({
    mutationFn: (decision: 'allow' | 'decline') =>
      api.resolveCapability({
        params: { id },
        payload: { messageId: permitting!.messageId, decision },
      }),
    onError: fail,
    onSettled: refresh,
  })

  const valid = answering ? quiz.valid : !!text.trim() || files.length > 0
  const submit = () => {
    if (locked || !valid || busy.current) return
    busy.current = true
    queue(
      answering
        ? {
            revision,
            text: '',
            pairs: pending.map((p, i) => {
              const r = quiz.replies()[i]!
              const choice = r.option === undefined ? '' : p.options[r.option]
              return {
                question: p.question,
                answer: [choice, r.text].filter(Boolean).join('\n'),
              }
            }),
          }
        : { revision, text, attachments: files.map((f) => f.name) },
    )
    if (answering) {
      send.mutate({
        text: '',
        files: [],
        refs: [],
        answers: quiz.replies(),
      })
      return
    }
    // the input is free for the next message as soon as this one is on its way
    send.mutate({ text, files, refs })
    edit('')
    attach([])
    refer([])
  }
  // why the send key waits, said when the pointer rests on it
  const waitFor = processing
    ? m.busyAnswering()
    : permitting
      ? m.decidePermit()
      : creating
        ? m.decideCreate()
        : reviewing
          ? m.needsReview()
          : null
  const limit = full || view?.turn?.errorCode === 'ASSISTANT_CONVERSATION_FULL'
  return (
    <>
      <ConfirmDialog
        open={discarding !== null}
        title={m.discardTitle()}
        description={m.startOver()}
        confirmLabel={m.discard()}
        cancelLabel={m.keep()}
        tone="destructive"
        onConfirm={() => {
          discarding?.()
          confirmDiscard(null)
        }}
        onCancel={() => confirmDiscard(null)}
      />
      {listing || (work && view) ? (
        <BackHead
          title={listing ? m.history() : m.work()}
          onBack={() => {
            list(false)
            showWork(false)
          }}
        />
      ) : (
        <Head
          title={view?.conversation.title ?? ''}
          begun={!!view}
          busy={send.isPending}
          onHistory={() => {
            list(true)
            showWork(false)
          }}
          onNew={() => switchTo('')}
          onWork={() => {
            showWork(true)
            list(false)
          }}
          onRename={(title) => rename.mutate({ id, revision, title })}
          onInfo={showInfo}
        />
      )}
      {view && work ? (
        <Overview work={view.work} />
      ) : listing ? (
        <History
          id={id}
          items={history.data?.pages.flatMap((p) => p.items) ?? []}
          loaded={!!history.data}
          onMore={history.hasNextPage ? () => void history.fetchNextPage() : undefined}
          onOpen={(next) => (next === id ? list(false) : switchTo(next))}
          onRename={(input) => rename.mutate(input)}
          onErase={(gone, done) => erase.mutate(gone, { onSuccess: done })}
          erasing={erase.isPending}
        />
      ) : (
        <>
          <Thread
            id={id}
            view={view}
            failed={detail.isError}
            onRetry={() => void detail.refetch()}
            displayName={displayName}
            open={state.open}
            phone={phone}
            outbox={posting ? outbox : null}
            processing={processing}
            progress={progress}
            answering={answering}
            onAnswer={() => skip('')}
            limit={limit}
            onCarry={carry.isPending ? undefined : () => carry.mutate()}
            permit={{ pending: permit.isPending, decide: (as) => permit.mutate(as) }}
            create={{ pending: resolve.isPending, decide: (as) => resolve.mutate(as) }}
            review={review}
            onReport={
              undelivered?.id === id && reviewing
                ? { pending: report.isPending, retry: () => report.mutate(undelivered) }
                : null
            }
          />
          <Composer
            draft={draft}
            quiz={quiz}
            asking={asking}
            tray={tray}
            begun={!!id}
            locked={locked}
            valid={valid}
            waitFor={waitFor}
            stoppedFor={stoppedFor}
            processing={processing}
            input={input}
            onSkip={() => skip(pendingKey)}
            onStop={
              running && !cancel.isPending
                ? () => {
                    if (view?.turn) cancel.mutate(view.turn.id)
                  }
                : undefined
            }
            onSubmit={submit}
          />
        </>
      )}
    </>
  )
}
