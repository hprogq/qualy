import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog } from '@qualy/ui/admin'
import { toast } from '@qualy/ui/toast'
import { assistantMaterials, isProposed, type AssistantMaterial } from '@qualy/ui-contract'
import {
  newId,
  PluginSurface,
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
import type { AssistantRefused, ConversationFull } from '../errors.ts'
import type { Answer, Send } from '../input.ts'
import type { Here } from '../view.ts'
import { client } from './api.ts'
import { fail } from './acts.ts'
import { isMissing, threadKey } from './dock.ts'
import type { Along } from './files.ts'
import { dockIn, keep, type Chosen } from './dock-state.ts'
import { Talking, type Look, type Outbox, type Talk } from './talk.ts'
import { useChanges } from './use-changes.ts'
import { useChoosing } from './use-choosing.ts'
import { useDraft } from './use-draft.ts'
import { useHere, useWhere } from './use-here.ts'
import { useQuiz } from './use-quiz.ts'
import { countOf, useThread, waitingIn } from './use-thread.ts'

// what one send carries, taken from the composer when it is sent
type Sending =
  | { readonly answers: Answer['answers'] }
  | {
      readonly answers?: undefined
      readonly text: string
      readonly files: readonly Along[]
      readonly materials: readonly Chosen[]
      readonly refs: readonly AssistantReference[]
      readonly ability: string | undefined
      readonly page: Send['page']
    }
type Failure = AssistantRefused | ConversationFull

export function TalkProvider({
  phone,
  kinds,
  materials,
  children,
}: {
  phone: boolean
  /** the kinds of thing there are, for one that is pointed at */
  kinds: readonly { readonly type: string; readonly icon: string }[]
  /** what of the product can go along with a message */
  materials: Talk['materials']
  children: ReactNode
}) {
  const state = useAssistant()
  const cache = useQueryClient()
  const hydrating = useHydrating()
  // the conversation the reader left open, which the server has already read
  const [id, select] = useState(() => dockIn(cache).conversation ?? '')
  const api = useApi(client).assistant
  const q = useApiQuery(client).assistant
  const run = useRunApi()
  const [look, turnTo] = useState<Look>('talk')
  const [outbox, queue] = useState<Outbox | null>(null)
  const draft = useDraft()
  const { text, edit, refs, refer, files, attach, materials: chosen, choose } = draft
  const where = useWhere()
  // the page somebody would not have go along, for as long as it is open
  const [left, leave] = useState<string | null>(null)
  const place = where && `${where.page} ${JSON.stringify(where.params)}`
  const apart = left !== null && left === place
  const here = useHere(where, state.open)
  const page = where && !apart ? where : undefined
  // something that is only proposed has no name anywhere but in here
  const { review } = state
  const proposed =
    review &&
    isProposed(review.object.id) &&
    where &&
    Object.values(where.params).includes(review.object.id)
      ? {
          icon: kinds.find(({ type }) => type === review.object.type)?.icon ?? 'file-text',
          name: review.object.name,
        }
      : null
  const about = apart ? null : (proposed ?? here.data?.about ?? null)
  const [filled, setFull] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const busy = useRef(false)
  const detail = useThread(id)
  const thread = detail.data
  // What was left open can be gone by now. There is nothing to load again
  // then: a new one is opened in its place, and what was typed stays.
  const missing = !!id && !thread && isMissing(detail.error)
  useEffect(() => {
    if (missing) select('')
  }, [missing])
  const asked = thread?.waiting
  const questions = asked?.kind === 'questions' ? asked.questions : []
  // an ability the assistant would use, waiting for the reader's word
  const permission = asked?.kind === 'permission' ? asked : null
  const deciding = countOf(waitingIn(thread), 'waiting')
  // Something the assistant did shows on the pages that list it without a
  // reload: what is on screen outside the panel is read again.
  const made = countOf(
    (thread?.entries ?? []).filter((entry) => entry.kind === 'change'),
    'done',
  )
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
    turnTo('talk')
    setFull(false)
    leave(null)
  }
  // Unsent words are asked about in the panel itself before anything
  // replaces them; nothing else - a page changing beside it - can.
  const [discarding, confirmDiscard] = useState<(() => void) | null>(null)
  const unsent = !!text.trim() || files.length > 0 || chosen.length > 0 || quiz.touched
  const guard = (go: () => void) => (unsent ? confirmDiscard(() => go) : go())
  /** what was sent last: the same once more, after a failure, is the same press */
  const press = useRef<{ readonly of: string; readonly key: string } | null>(null)
  const switchTo = (next: string) => {
    if (next !== '' && next === id) return turnTo('talk')
    guard(() => {
      clear()
      press.current = null
      queue(null)
      select(next)
    })
  }
  // a page's request is taken once, when it arrives, and is the reader's to
  // finish: the input has the focus, with the caret after the words
  const [handed, hand] = useState(0)
  const taken = useRef<typeof state.request>(undefined)
  useEffect(() => {
    const request = state.request
    if (!request || taken.current === request) return
    taken.current = request
    updateAssistant({ request: undefined })
    if (request.fresh) return switchTo('')
    guard(() => {
      turnTo('talk')
      draft.clear()
      edit(request.text)
      refer(request.references)
      hand((n) => n + 1)
    })
  })
  useEffect(() => {
    // in a hand the keyboard would come up with it, over what is to be read
    if (state.open && look === 'talk' && !phone) input.current?.focus()
  }, [state.open, look, id, phone])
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
    mutationFn: (_: void) => api.createConversation({ payload: { carryFrom: id } }),
    onSuccess: (result) => {
      select(result.id)
      setFull(false)
    },
    onError: fail,
    onSettled: refresh,
  })
  const send = useApiMutation<{ id: string }, Failure, Sending>({
    mutationFn: async (draft: Sending) => {
      let target = id
      if (!target) {
        target = (await run(api.createConversation({ payload: {} }))).id
        select(target)
      }
      const params = { id: target }
      const of = JSON.stringify([
        target,
        draft.answers ?? [
          draft.text,
          draft.files.map(({ id }) => id),
          draft.materials.map(({ id }) => id),
        ],
      ])
      if (press.current?.of !== of) press.current = { of, key: newId() }
      const request = { revision, key: press.current.key }
      const { answers } = draft
      if (answers) return run(api.answerQuestions({ params, payload: { ...request, answers } }))
      const attachmentIds = draft.files.flatMap(({ id }) => id ?? [])
      return run(
        api.sendMessage({
          params,
          payload: {
            ...request,
            text: draft.text,
            ...(attachmentIds.length ? { attachmentIds } : {}),
            ...(draft.materials.length
              ? {
                  materials: draft.materials.map(({ from, id, within }) => ({
                    from,
                    id,
                    ...(within ? { within } : {}),
                  })),
                }
              : {}),
            ...(draft.refs.length ? { references: draft.refs } : {}),
            ...(draft.page ? { page: draft.page } : {}),
            ...(draft.ability ? { ability: draft.ability } : {}),
            zone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
        }),
      )
    },
    onSuccess: (_, draft) => {
      press.current = null
      if (draft.answers) quiz.reset()
    },
    onError: (refusal: Failure) => {
      if (refusal._tag === 'ASSISTANT_CONVERSATION_FULL') return setFull(true)
      // somebody goes on with it in another window: what they said there is
      // read now, and what was sent here is theirs to send again
      if (refusal.reason === 'conflict') return void toast.message(m.movedOn())
      // what was chosen and not sent is not kept for good
      if (refusal.reason === 'file-gone') {
        attach([])
        return void toast.error(m.fileGone())
      }
      fail()
    },
    onSettled: async (sent, error, draft) => {
      busy.current = false
      if (error) {
        queue(null)
        // what was sent comes back, unless something new was written meanwhile
        if (!draft.answers) {
          edit((now) => now || draft.text)
          if (error._tag !== 'ASSISTANT_REFUSED' || error.reason !== 'file-gone')
            attach((now) => (now.length ? now : draft.files))
          choose((now) => (now.length ? now : draft.materials))
          refer((now) => (now.length ? now : draft.refs))
        }
      }
      await refresh()
      // it stands in the conversation by now, also where that was so before:
      // an answer can be lost on the way, and the same press comes once more
      if (sent && cache.getQueryState(threadKey(sent.id))?.isInvalidated === false) queue(null)
    },
  })
  const retry = useApiMutation({
    mutationFn: (_: void) => api.retryTurn({ params: { id }, payload: { revision, key: newId() } }),
    onError: fail,
    onSettled: refresh,
  })
  const posting = (!!outbox && revision <= outbox.revision) || retry.isPending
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

  // ---- how it stands, for whoever has the panel put away
  const broken = thread?.turn?.broken
  const waits = processing ? 0 : deciding + (questions.length || permission ? 1 : 0)
  const [news, tell] = useState<{ readonly of: string; readonly how: 'done' | 'failed' }>()
  const worked = useRef(false)
  useEffect(() => {
    if (state.open) tell(undefined)
    else if (worked.current && !processing && broken !== 'stopped')
      tell({ of: id, how: thread?.turn?.status === 'interrupted' ? 'failed' : 'done' })
    worked.current = processing
  }, [state.open, processing, broken, thread?.turn?.status, id])
  const activity = processing
    ? 'running'
    : waits
      ? 'waiting'
      : news?.of === id && id
        ? news.how
        : undefined
  useEffect(() => {
    updateAssistant({ activity, waits })
  }, [activity, waits])
  useEffect(() => () => updateAssistant({ activity: undefined, waits: undefined }), [])
  // This document never loses the conversation, whichever shell draws the
  // panel. The next one starts anew after a panel put away, unless there is
  // something to come back to: a turn that has not finished, whose key goes
  // on saying so.
  const resume = state.open || detail.isLoading || activity === 'running' || activity === 'waiting'
  useEffect(() => {
    if (!hydrating) keep(cache, { conversation: id || undefined, resume })
  }, [hydrating, resume, id, cache])
  useEffect(() => {
    if (outbox && revision > outbox.revision) queue(null)
  }, [revision, outbox])

  // Questions the reader put aside to write their own message instead; the
  // set is named by its calls, so a new set of questions asks again.
  const pendingKey = questions.map((p) => p.callId).join(',')
  const [skipped, skip] = useState('')
  const answering = questions.length > 0 && skipped !== pendingKey
  const asking = !!quiz.question && !processing && answering
  // a message goes with all that stands beside it, or not yet
  const valid = answering
    ? quiz.valid
    : files.every(({ state }) => state === 'there') &&
      (!!text.trim() || files.length > 0 || chosen.length > 0)
  const rename = useApiMutation({
    mutationFn: (input: { id: string; revision: number; title: string }) =>
      api.renameConversation({
        params: { id: input.id },
        payload: { revision: input.revision, title: input.title },
      }),
    onError: fail,
    onSettled: refresh,
  })
  const drawnBy = (from: string) => materials.find(({ id }) => id === from)?.icon ?? 'file-text'
  const post = (words: string, ability: string | undefined, along = chosen) => {
    busy.current = true
    const on = refs.length ? [] : about ? [about] : []
    queue({
      revision,
      text: words,
      files: [
        ...files.map(({ name }) => ({ name, icon: null })),
        ...along.map(({ name, from }) => ({ name, icon: drawnBy(from) })),
      ],
      on,
    })
    const sent = page && {
      id: page.page,
      params: page.params,
      ...(page.unsaved ? { unsaved: true } : {}),
    }
    // the input is free for the next message as soon as this one is on its way
    send.mutate({ text: words, files, materials: along, refs, page: sent, ability })
    draft.clear()
  }
  const submit = () => {
    if (locked || !valid || busy.current) return
    if (!answering) return post(text, draft.ability)
    busy.current = true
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
  }
  // what of the product goes along is chosen in a window of its plugin's; it
  // stays drawn until it has gone away
  const [choosing, chooseFrom] = useChoosing()
  /** what is offered to begin with: sent as it is, or put before the reader to say the rest */
  const begin = (ask: Here['asks'][number]) => {
    const { ability, says, write, material } = ask
    if (locked || busy.current) return
    if (material) return chooseFrom(material.from, ask)
    if (!write) return post(says, ability ?? undefined)
    draft.begin(ability ?? undefined, write.wants ?? undefined)
    edit(write.fill)
    hand((n) => n + 1)
  }
  const icons = useMemo(() => new Map(kinds.map(({ type, icon }) => [type, icon])), [kinds])
  const talk: Talk = {
    phone,
    open: state.open,
    look,
    turnTo,
    id,
    thread,
    hearing: detail.hearing,
    lost: detail.isError && !missing,
    reload: () => void detail.refetch(),
    here: here.data,
    about,
    leaveOut: () => leave(place ?? null),
    draft,
    quiz,
    asking,
    questions: questions.length,
    answerNow: () => skip(''),
    skip: () => skip(pendingKey),
    input,
    outbox: posting ? outbox : null,
    processing,
    locked,
    valid,
    submit,
    stop:
      running && !cancel.isPending
        ? () => {
            if (thread.turn) cancel.mutate(thread.turn.id)
          }
        : undefined,
    again: retry.isPending ? undefined : () => retry.mutate(),
    begin,
    materials,
    choose: chooseFrom,
    permit: (decision) => {
      if (permission) permit.mutate({ messageId: permission.messageId, decision })
    },
    permitting: permit.isPending,
    changes,
    full: filled || broken === 'full',
    carry: carry.isPending ? undefined : () => carry.mutate(),
    switchTo,
    rename: (input) => rename.mutate(input),
    erase: (gone, done) => erase.mutate(gone, { onSuccess: () => done?.() }),
    erasing: erase.isPending,
    iconOf: (type) => icons.get(type) ?? 'file-text',
  }
  return (
    <Talking value={talk}>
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
      {children}
      {choosing && (
        <PluginSurface
          key={choosing.turn}
          surface={{ kind: 'slot', slot: assistantMaterials.key, id: choosing.from }}
          props={{
            context: {
              open: choosing.open,
              held: chosen.filter(({ from }) => from === choosing.from),
              act: choosing.ask?.material?.act ?? null,
              onTake: (taken: readonly AssistantMaterial[]) => {
                const along = taken.map((one) => ({ ...one, from: choosing.from }))
                const { ask } = choosing
                if (ask) return post(ask.says, ask.ability ?? undefined, along)
                choose([...chosen.filter(({ from }) => from !== choosing.from), ...along])
                hand((n) => n + 1)
              },
              onClose: choosing.close,
            },
          }}
          loading={null}
          fallback={() => <NotChosen onClose={choosing.close} />}
          missing={<NotChosen onClose={choosing.close} />}
        />
      )}
    </Talking>
  )
}

/** a window that did not come up is not waited for */
function NotChosen({ onClose }: { onClose: () => void }) {
  const gone = useRef(onClose)
  gone.current = onClose
  useEffect(() => {
    fail()
    gone.current()
  }, [])
  return null
}
