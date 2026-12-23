import { useEffect, useRef, useState } from 'react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog } from '@qualy/ui/admin'
import { downloadText, fileNameOf } from '@qualy/ui/download'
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
  useOpenPage,
  useRunApi,
  type AssistantReference,
} from '@qualy/web-runtime'
import * as m from '#messages'
import type { AssistantRefused, ConversationFull, SensitiveInput } from '../errors.ts'
import type { Answer, Send } from '../input.ts'
import { useAbilities } from './access.ts'
import { client } from './api.ts'
import { Card } from './Card.tsx'
import { Composer } from './Composer.tsx'
import { fail } from './controls.tsx'
import { historyKey } from './dock.ts'
import { dockIn, keep } from './dock-state.ts'
import { BackHead, Head } from './Head.tsx'
import { History } from './History.tsx'
import { Overview } from './Overview.tsx'
import { Permission } from './Permission.tsx'
import { Thread, type Outbox } from './Thread.tsx'
import { useChanges } from './use-changes.ts'
import { unsendable, useDraft } from './use-draft.ts'
import { useQuiz } from './use-quiz.ts'
import { useThread, waitingIn } from './use-thread.ts'
import { Welcome } from './Welcome.tsx'

// what one send carries, taken from the composer when it is sent
type Sending =
  | { readonly answers: Answer['answers'] }
  | {
      readonly answers?: undefined
      readonly text: string
      readonly files: readonly File[]
      readonly refs: readonly AssistantReference[]
      readonly ability: string | undefined
      readonly page: Send['page']
    }
type Failure = AssistantRefused | ConversationFull | SensitiveInput
/** what a message says, to tell whether it has been touched since */
const contentOf = (text: string, files: readonly File[]) =>
  JSON.stringify([text, files.map((f) => [f.name, f.size, f.lastModified])])

/** where the reader is, for a message to be read by: the page, and what it is about */
function useWhereabouts(): Send['page'] {
  const open = useOpenPage()
  const { location } = useAssistant()
  if (!open) return undefined
  const { id, params, object, within } = open
  const here = { id, params, ...(within ? { within } : {}) }
  const named =
    location?.type === object?.type && location?.id === object?.id ? location : undefined
  if (!named) return here
  const { unsaved: _, ...about } = named
  return { ...here, object: about }
}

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
  const page = useWhereabouts()
  const abilities = useAbilities().data?.abilities ?? []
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
  const thread = detail.data
  const asked = thread?.waiting
  const questions = asked?.kind === 'questions' ? asked.questions : []
  // an ability the assistant would use, waiting for the reader's word
  const permitting = asked?.kind === 'permission' ? asked : null
  const deciding = waitingIn(thread).length
  // Something the assistant did shows on the pages that list it without a
  // reload: what is on screen outside the panel is read again.
  const made =
    thread?.entries.filter((entry) => entry.kind === 'change' && entry.status === 'done').length ??
    0
  const seen = useRef<{ id: string; made: number } | null>(null)
  useEffect(() => {
    const was = seen.current
    seen.current = { id, made }
    if (was?.id === id && made > was.made)
      void cache.invalidateQueries({ predicate: (x) => x.queryKey[0] !== 'assistant' })
  }, [id, made, cache])
  const running = thread?.turn?.status === 'running'
  const revision = thread?.conversation.revision ?? 0
  const quiz = useQuiz(questions)
  const refresh = () => cache.invalidateQueries({ queryKey: q.key() })
  const changes = useChanges(id, thread, refresh)
  const clear = () => {
    draft.clear()
    quiz.reset()
    showWork(false)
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
  const [handed, hand] = useState(0)
  const taken = useRef<typeof state.request>(undefined)
  useEffect(() => {
    const request = state.request
    if (!request || taken.current === request) return
    taken.current = request
    updateAssistant({ request: undefined })
    guard(() => {
      showWork(false)
      list(false)
      draft.clear()
      edit(request.text)
      refer(request.references)
      draft.begin(request.ability)
      hand((n) => n + 1)
    })
  })
  useEffect(() => {
    if (state.open && !listing) input.current?.focus()
  }, [state.open, listing, id])
  useEffect(() => {
    const el = input.current
    if (!handed || !el) return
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
  }, [handed])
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
      const { answers } = draft
      if (answers) return run(api.answerQuestions({ params, payload: { ...request, answers } }))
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
            ...(draft.refs.length ? { references: draft.refs } : {}),
            ...(draft.page ? { page: draft.page } : {}),
            ...(draft.ability ? { ability: draft.ability } : {}),
          },
        }),
      )
    },
    onSuccess: (_, draft) => {
      key.current = ''
      if (draft.answers) quiz.reset()
    },
    onError: (refusal: Failure, draft) => {
      queue(null)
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
  const permit = useApiMutation({
    mutationFn: ({ messageId, decision }: { messageId: string; decision: 'allow' | 'decline' }) =>
      api.permitAbility({ params: { id }, payload: { messageId, decision } }),
    onError: fail,
    onSettled: refresh,
  })
  // Nothing that waits for the reader keeps them from writing; what is
  // being carried out does, since the conversation goes on from it.
  const locked =
    send.isPending || processing || permit.isPending || changes.deciding || (!!id && !thread)
  const activity = processing
    ? 'running'
    : asked || deciding
      ? 'waiting'
      : thread?.turn?.status === 'interrupted'
        ? 'interrupted'
        : thread?.turn
          ? 'done'
          : undefined
  const progress = processing
    ? (thread?.turn?.current?.label ?? m.sending())
    : questions.length
      ? m.waiting()
      : permitting
        ? m.needsPermit({ name: permitting.ability.name })
        : deciding
          ? m.toDecide({ count: deciding })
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
    state.open || phone || detail.isLoading || activity === 'running' || activity === 'waiting'
  useEffect(() => {
    if (!hydrating) keep(cache, { conversation: id || undefined, resume })
  }, [hydrating, resume, id, cache])
  useEffect(() => () => updateAssistant({ activity: undefined, progress: undefined }), [])
  useEffect(() => {
    if (outbox && !posting) queue(null)
  }, [posting, outbox])
  // Questions the reader put aside to write their own message instead; the
  // set is named by its calls, so a new set of questions asks again.
  const pendingKey = questions.map((p) => p.callId).join(',')
  const [skipped, skip] = useState('')
  const answering = questions.length > 0 && skipped !== pendingKey
  const asking = !!quiz.question && !processing && answering
  const stoppedFor =
    stopped?.content === (asking ? quiz.content : contentOf(text, files)) ? stopped.found : []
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
  const valid = answering ? quiz.valid : !!text.trim() || files.length > 0
  const submit = () => {
    if (locked || !valid || busy.current) return
    busy.current = true
    if (answering) {
      const answers = quiz.replies()
      queue({
        revision,
        text: '',
        pairs: questions.map(({ question, options }, i) => {
          const { option, text } = answers[i]!
          const choice = option === undefined ? '' : options[option]
          return { question, answer: [choice, text].filter(Boolean).join('\n') }
        }),
      })
      send.mutate({ answers })
      return
    }
    queue({ revision, text, files: files.map((f) => f.name) })
    // the input is free for the next message as soon as this one is on its way
    send.mutate({ text, files, refs, page, ability: draft.ability })
    draft.clear()
  }
  const save = useApiMutation({
    mutationFn: ({ message, index }: { message: string; index: number }) =>
      api.getFile({ params: { id, message, file: String(index + 1) } }),
    onSuccess: ({ name, text }) => downloadText({ filename: fileNameOf([name], ''), text }),
    onError: fail,
  })
  const icons = new Map(
    abilities.flatMap(({ objects }) => objects.map(({ type, icon }) => [type, icon] as const)),
  )
  const limit = full || thread?.turn?.errorCode === 'ASSISTANT_CONVERSATION_FULL'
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
      {listing || (work && thread) ? (
        <BackHead
          title={listing ? m.history() : m.work()}
          onBack={() => {
            list(false)
            showWork(false)
          }}
        />
      ) : (
        <Head
          title={thread?.conversation.title ?? ''}
          begun={!!thread}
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
      {thread && work ? (
        <Overview work={thread.overview} revoking={changes.revoking} onRevoke={changes.onRevoke} />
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
            thread={thread}
            failed={detail.isError}
            onRetry={() => void detail.refetch()}
            welcome={
              <Welcome
                displayName={displayName}
                abilities={abilities}
                onStart={({ ability, words }) => {
                  edit(words)
                  draft.begin(ability)
                  hand((n) => n + 1)
                }}
              />
            }
            open={state.open}
            outbox={posting ? outbox : null}
            processing={processing}
            answering={answering}
            onAnswer={() => skip('')}
            limit={limit}
            onCarry={carry.isPending ? undefined : () => carry.mutate()}
            permission={
              permitting && (
                <Permission
                  ability={permitting.ability}
                  pending={permit.isPending}
                  decide={(decision) =>
                    permit.mutate({ messageId: permitting.messageId, decision })
                  }
                />
              )
            }
            change={(entry) => <Card entry={entry} {...changes.of(entry)} />}
            onFile={(message, index) => {
              if (!save.isPending) save.mutate({ message, index })
            }}
          />
          <Composer
            draft={draft}
            iconOf={(type) => icons.get(type) ?? 'box'}
            quiz={quiz}
            asking={asking}
            tray={tray}
            begun={!!id}
            locked={locked}
            valid={valid}
            waitFor={processing ? m.busyAnswering() : null}
            stoppedFor={stoppedFor}
            processing={processing}
            input={input}
            onSkip={() => skip(pendingKey)}
            onStop={
              running && !cancel.isPending
                ? () => {
                    if (thread.turn) cancel.mutate(thread.turn.id)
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
