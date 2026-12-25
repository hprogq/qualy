import { type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { usePageQueryState, usePageQueryUpdate } from '@qualy/web-runtime'
import { ConfirmDialog } from '@qualy/ui/admin'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { useLingering } from '@qualy/ui/use-lingering'
import type { ItemDto } from '../../entry/model.ts'
import { useOwnClaimActs } from '../../entry/own-acts.ts'
import { useMarkEntryRead } from '../../entry/reading-marks.ts'
import { abandonConsequence } from '../../entry/standing.ts'
import { type Claim, pathOf } from '../model.ts'
import { sentences, titleOf } from '../words.ts'
import { type ClaimHand, HandCtx } from './hand.ts'
import {
  AppealDialog,
  EntryDialog,
  fetchLayers,
  MissingClaimSheet,
  OwnClaimSheet,
  SupplementAnswerDialog,
} from './layers.ts'
import { useDeclare } from './use-declare.ts'
import type { OwnClaims } from './use-own-claims.ts'
import * as m from '#messages'

// The owner's claims in hand, on whichever page lists them: the drawer of the
// one that is open, the form of the one being written, and the questions put
// before anything that cannot simply be undone.
//
// Which claim is open and which is being written is in the address, so a
// reload keeps it and a link carries it. On a phone each is a step to come
// back from; side by side with its list it is not, and ten claims looked at
// must not cost ten presses of back.

type Asking = { readonly act: 'give-up' | 'withdraw' | 'submit'; readonly claim: Claim }

/** what giving a claim up takes with it, besides the claim */
const TAKES = {
  'appeal-and-result': m.claims_giveUpContestedCounted,
  appeal: m.claims_giveUpContested,
  'reopen-and-result': m.claims_giveUpReopenedCounted,
  reopen: m.claims_giveUpReopened,
  result: m.claims_giveUpSettled,
  claim: m.claims_giveUpReview,
} as const

export function OwnClaimHost({
  own,
  among,
  children,
}: {
  own: OwnClaims
  /** the claims of the list on screen, in its order: what previous and next go through */
  among: readonly string[]
  children: ReactNode
}) {
  const phone = useIsMobile()
  const navigate = useNavigate()
  const updateQuery = usePageQueryUpdate()
  const [detail] = usePageQueryState('detail')
  const [filing] = usePageQueryState('entry')
  const [asked] = usePageQueryState('open')
  const { batch, byId, gates } = own
  const round = { status: batch.status, phaseName: batch.currentPhaseName }
  const materialRange = batch.materialRange

  const acts = useOwnClaimActs({
    items: own.items,
    entries: own.claims.map((claim) => claim.entry),
    materialRange,
  })
  const declare = useDeclare(own)
  const [appealing, setAppealing] = useState<Claim | null>(null)
  const [answering, setAnswering] = useState<Claim | null>(null)
  const [asking, setAsking] = useState<Asking | null>(null)
  const busy = acts.isPending || declare.isPending

  // once the page has its claims, what opens over them is fetched while nobody
  // is waiting for it
  const listed = own.claims.length > 0
  useEffect(() => {
    if (!listed) return
    const later = setTimeout(fetchLayers, 800)
    return () => clearTimeout(later)
  }, [listed])

  // ---- which is open, and the way back from it ----
  /** steps taken from here, so that closing leads back rather than onwards */
  const steps = useRef(0)
  const step = useCallback(
    (patch: Record<string, string>) => {
      if (phone) steps.current += 1
      updateQuery(patch, { history: phone ? 'push' : 'replace' })
    },
    [phone, updateQuery],
  )
  const back = useCallback(
    (patch: Record<string, string>) => {
      if (steps.current > 0) {
        steps.current -= 1
        void navigate(-1)
      } else updateQuery(patch, { history: 'replace' })
    },
    [navigate, updateQuery],
  )
  // the browser's own back closes a layer too, and leaves one step fewer to take
  useEffect(() => {
    const layers = (detail === '' ? 0 : 1) + (filing === '' ? 0 : 1)
    steps.current = Math.min(steps.current, layers)
  }, [detail, filing])
  const open = useCallback((id: string) => step({ detail: id }), [step])
  const write = useCallback((id: string) => step({ entry: id }), [step])

  const opened = byId.get(detail) ?? null
  const lingering = useLingering(opened)
  // the claim being written: 'new' is one about to exist on a question,
  // anything else one of theirs by its id
  const written = filing === '' || filing === 'new' ? null : (byId.get(filing) ?? null)
  const begun = own.items.find((one) => one.id === asked) ?? null
  const writing =
    written !== null
      ? { item: written.item, path: written.path, claim: written }
      : filing === 'new' && begun !== null
        ? { item: begun, path: pathOf(begun, own.groups), claim: null }
        : null
  const lingeringForm = useLingering(writing)

  // a claim the address names that is not theirs, or not there any more
  const missing =
    own.fresh &&
    ((detail !== '' && opened === null) || (filing !== '' && filing !== 'new' && written === null))
  const lingeringMissing = useLingering(missing ? true : null)

  // A result is read by opening its claim: its drawer, or its form, which
  // opens on the words it came back with. One that lands while the claim is
  // open is read as it lands.
  const markRead = useMarkEntryRead(batch.id).mutate
  const reading = [opened, written]
    .flatMap((claim) => (claim?.fresh === true ? [claim.id] : []))
    .join()
  useEffect(() => {
    for (const id of reading === '' ? [] : reading.split(',')) markRead(id)
  }, [reading, markRead])

  const file = useCallback(
    (item: ItemDto) => {
      if (item.itemType === 'declaration') declare.mutate(item)
      else step({ open: item.id, entry: 'new' })
    },
    [declare, step],
  )
  const giveUp = useCallback((claim: Claim) => setAsking({ act: 'give-up', claim }), [])
  const proceed = useCallback(
    (claim: Claim) => {
      if (claim.entry.supplement !== null) setAnswering(claim)
      else if (claim.entry.capabilities.edit.state === 'available') write(claim.id)
      else open(claim.id)
    },
    [open, write],
  )
  const hand = useMemo(
    (): ClaimHand => ({ open, proceed, giveUp, file, busy }),
    [open, proceed, giveUp, file, busy],
  )

  const setStatus = (claim: Claim, status: 'in_review' | 'draft' | 'voided') => {
    const revision = claim.entry.currentRevision?.id
    const question = claim.item.currentRevision?.id
    acts.mutate({
      entryId: claim.id,
      itemId: claim.item.id,
      status,
      // handing it in is about today's question and the version on screen;
      // taking it back or giving it up is about the claim alone
      ...(status !== 'in_review'
        ? {}
        : {
            ...(question === undefined ? {} : { expectedItemRevisionId: question }),
            ...(revision === undefined ? {} : { expectedEntryRevisionId: revision }),
          }),
    })
  }

  const at = among.indexOf(detail)
  const move = (by: number) => {
    const next = among[(at + by + among.length) % among.length]
    if (next !== undefined) updateQuery({ detail: next }, { history: 'replace' })
  }
  const lingeringAppeal = useLingering(appealing)
  const lingeringAnswer = useLingering(answering)
  const lingeringAsk = useLingering(asking)

  return (
    <HandCtx value={hand}>
      {children}
      <Suspense fallback={null}>
        {lingering !== null && (
          <OwnClaimSheet
            open={opened !== null}
            own={own}
            claim={opened ?? lingering}
            round={round}
            busy={busy}
            place={
              at === -1
                ? null
                : {
                    at: at + 1,
                    of: among.length,
                    onPrevious: () => move(-1),
                    onNext: () => move(1),
                  }
            }
            onClose={() => back({ detail: '' })}
            onAnswer={() => setAnswering(opened ?? lingering)}
            onAct={(act) => {
              const claim = opened ?? lingering
              if (act === 'appeal') setAppealing(claim)
              else if (act === 'write') write(claim.id)
              else setAsking({ act, claim })
            }}
          />
        )}
      </Suspense>
      <Suspense fallback={null}>
        {lingeringMissing !== null && (
          <MissingClaimSheet
            open={missing}
            onClose={() => updateQuery({ detail: '', entry: '' }, { history: 'replace' })}
          />
        )}
      </Suspense>
      <Suspense fallback={null}>
        {lingeringForm !== null && own.participantId !== null && (
          <EntryDialog
            key={lingeringForm.claim?.id ?? `new:${lingeringForm.item.id}`}
            open={writing !== null}
            batchId={batch.id}
            materialRange={materialRange}
            participantId={own.participantId}
            item={lingeringForm.item}
            entry={lingeringForm.claim?.entry ?? null}
            submitGate={gates.get(lingeringForm.item.id)?.submit}
            trail={lingeringForm.path}
            siblings={own.claims.flatMap((claim) =>
              claim.item.id === lingeringForm.item.id && claim.id !== lingeringForm.claim?.id
                ? [claim.entry]
                : [],
            )}
            onClose={() => back({ entry: '' })}
            onSaved={() => {
              back({ entry: '' })
              own.refresh()
            }}
            onStale={own.refresh}
            onChangedElsewhere={own.refresh}
          />
        )}
      </Suspense>
      <Suspense fallback={null}>
        {lingeringAppeal !== null && (
          <AppealDialog
            // keyed by what it is about, so a second does not open on the first one's words
            key={lingeringAppeal.id}
            open={appealing !== null}
            entryId={lingeringAppeal.id}
            onClose={() => setAppealing(null)}
            onDone={() => {
              setAppealing(null)
              own.refresh()
            }}
          />
        )}
      </Suspense>
      <Suspense fallback={null}>
        {lingeringAnswer?.entry.supplement != null && (
          <SupplementAnswerDialog
            key={lingeringAnswer.entry.supplement.requestId}
            open={answering !== null}
            entry={lingeringAnswer.entry}
            supplement={lingeringAnswer.entry.supplement}
            onClose={() => setAnswering(null)}
            onDone={() => {
              setAnswering(null)
              own.refresh()
            }}
          />
        )}
      </Suspense>
      {lingeringAsk !== null && (
        <Sure
          open={asking !== null}
          asking={lingeringAsk}
          mayFileAgain={
            gates.get(lingeringAsk.claim.item.id)?.create.state === 'available' ||
            gates.get(lingeringAsk.claim.item.id)?.create.reason === 'account-ceiling-reached'
          }
          mayHandIn={gates.get(lingeringAsk.claim.item.id)?.submit.state === 'available'}
          busy={acts.isPending}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            const { act, claim } = lingeringAsk
            setAsking(null)
            setStatus(
              claim,
              act === 'submit' ? 'in_review' : act === 'withdraw' ? 'draft' : 'voided',
            )
            if (act === 'give-up' && detail === claim.id) back({ detail: '' })
          }}
        />
      )}
    </HandCtx>
  )
}

/** the question before a claim changes hands: what it comes to, and whether it can be undone */
function Sure({
  open,
  asking: { act, claim },
  mayFileAgain,
  mayHandIn,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean
  asking: Asking
  /** the question still takes a claim from them */
  mayFileAgain: boolean
  mayHandIn: boolean
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const locale = useLocale()
  const title = titleOf(claim.name, claim.item.title)
  const consequence = abandonConsequence(claim.entry)
  const words =
    act === 'give-up'
      ? {
          title: m.claims_giveUpTitle({ title }),
          description: sentences(
            [
              claim.state === 'draft' ? m.claims_giveUpDraft() : TAKES[consequence](),
              mayFileAgain
                ? claim.item.maxEntries === null
                  ? m.claims_mayFileAgain()
                  : m.claims_mayFileAgainSeat()
                : m.claims_mayNotFileAgain(),
              ...(claim.state === 'draft' ? [] : [m.claims_accountKept()]),
            ],
            locale,
          ),
          confirm: m.entry_abandon(),
        }
      : act === 'withdraw'
        ? {
            title: m.entry_withdrawConfirm(),
            // taken back while nothing can be handed in, it stays a draft
            description: (mayHandIn ? m.entry_withdrawConfirmHint : m.entry_withdrawFinalHint)(),
            confirm: m.entry_withdraw(),
          }
        : {
            title: m.entry_submitConfirm(),
            description: m.entry_submitConfirmHint(),
            confirm: (claim.state === 'draft' ? m.entry_submit : m.entry_resubmit)(),
          }
  return (
    <ConfirmDialog
      open={open}
      tone={act === 'withdraw' && !mayHandIn ? 'destructive' : 'default'}
      title={words.title}
      description={words.description}
      {...(act === 'give-up' ? { descriptionData: { 'data-consequence': consequence } } : {})}
      confirmLabel={words.confirm}
      cancelLabel={commonMessages.action_cancel()}
      pending={busy}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}
