import { type ReactNode, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { PageLink } from '@qualy/web-runtime'
import type { PendingCharter } from '../api.ts'
import { Pieces } from '../kit/Pieces.tsx'
import { StateWord } from '../kit/StateWord.tsx'
import { lockedWords, unreadableWords } from '../words/reading-words.ts'
import { Unlock } from './Unlock.tsx'
import { useImportActs } from './use-import-acts.ts'
import type { Upload, Uploads } from './use-uploads.ts'
import * as m from '#messages'

// What there is to say of a file on its way to be a charter, and what is to be
// done about it: the same at a desk, where it stands in a line of a table, and
// in the hand.

const styles = stylex.create({
  keys: { display: 'inline-flex', alignItems: 'center', gap: 2 },
  way: { display: 'inline-flex' },
  password: { display: 'flex', alignItems: 'center', gap: 8 },
})

const small = { size: 'xs', variant: 'outline' } as const
const smaller = { size: 'xs', variant: 'ghost' } as const

/** how far it has got, or what it waits for */
export function PendingState({
  one,
  whole = false,
}: {
  readonly one: PendingCharter
  readonly whole?: boolean
}) {
  const { state, reason, pagesRead, pagesTotal, doubts, likely, fileName } = one
  switch (state) {
    case 'waiting':
      return <StateWord whole={whole}>{m.waits()}</StateWord>
    case 'reading':
      return pagesTotal === null ? (
        <StateWord whole={whole}>{m.state_reading()}</StateWord>
      ) : (
        <Pieces
          done={pagesRead}
          of={pagesTotal}
          words={m.pending_reading({ done: Math.min(pagesRead + 1, pagesTotal), of: pagesTotal })}
        />
      )
    case 'locked':
      return (
        <StateWord whole={whole} tone={reason === null ? 'due' : 'bad'}>
          {reason === null ? m.way_locked() : lockedWords(reason)}
        </StateWord>
      )
    case 'unreadable':
      return (
        <StateWord whole={whole} tone="bad">
          {unreadableWords(reason, fileName)}
        </StateWord>
      )
    default:
      if (likely !== null) {
        return likely.how === 'same' ? (
          <StateWord whole={whole}>{m.likely_same()}</StateWord>
        ) : (
          <StateWord whole={whole} tone="due">
            {m.likely_later({ title: likely.title })}
          </StateWord>
        )
      }
      return (
        <StateWord whole={whole} tone="due">
          {doubts > 0 ? m.left_doubts({ count: doubts }) : m.state_unpublished()}
        </StateWord>
      )
  }
}

/** asks for what a file opens with, at the key that says so */
function PasswordKey({
  busy,
  onUnlock,
}: {
  readonly busy: boolean
  readonly onUnlock: (password: string) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button {...small}>{m.act_password()}</Button>
      </PopoverTrigger>
      <PopoverContent align="end" width={320} aria-label={m.act_password()}>
        <div {...stylex.props(styles.password)}>
          <Unlock
            busy={busy}
            onUnlock={(password) => {
              setOpen(false)
              onUnlock(password)
            }}
          />
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** another file in the place of one nobody could read */
function AnotherKey({ onFile }: { readonly onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button {...small} onClick={() => input.current?.click()}>
        {m.act_rechoose()}
      </Button>
      <input
        ref={input}
        type="file"
        hidden
        data-testid="another-file"
        onChange={(event) => {
          const [file] = event.target.files ?? []
          event.target.value = ''
          if (file !== undefined) onFile(file)
        }}
      />
    </>
  )
}

/**
 * What is to be done about it, at the end of its line. In the hand a press on
 * the line opens it, and only what cannot be done there has a key of its own.
 */
export function PendingActs({
  one,
  uploads,
  hand = false,
}: {
  readonly one: PendingCharter
  readonly uploads: Uploads
  readonly hand?: boolean
}) {
  const acts = useImportActs(one)
  const { state, reason, likely, doubts, charterId, unit } = one
  const drop = (
    <Button {...smaller} disabled={acts.busy} onClick={() => acts.drop.mutate()}>
      {m.act_drop()}
    </Button>
  )
  const open = (word: string, id = charterId) => (
    <PageLink
      page="assessment-basis/charter"
      params={{ charterId: id }}
      className={stylex.props(styles.way).className}
    >
      <Button {...small}>{word}</Button>
    </PageLink>
  )
  const keys = ((): ReactNode => {
    switch (state) {
      case 'locked':
        return reason === 'office' ? (
          <>
            <AnotherKey onFile={(file) => uploads.add([file], unit, charterId)} />
            {drop}
          </>
        ) : (
          <PasswordKey busy={acts.busy} onUnlock={(password) => acts.unlock.mutate(password)} />
        )
      case 'unreadable':
        return (
          <>
            {reason?.startsWith('gave-up') ? (
              <Button {...small} disabled={acts.busy} onClick={() => acts.again.mutate()}>
                {m.act_readAgain()}
              </Button>
            ) : (
              <AnotherKey onFile={(file) => uploads.add([file], unit, charterId)} />
            )}
            {drop}
          </>
        )
      case 'waiting':
      case 'reading':
        return null
      default:
        if (likely?.how === 'same') {
          return (
            <>
              {open(m.act_seeThere(), likely.id)}
              {drop}
            </>
          )
        }
        if (likely !== null) {
          return (
            <>
              {likely.kept && (
                <Button
                  {...small}
                  disabled={acts.busy}
                  onClick={() => acts.decide.mutate('edition')}
                >
                  {m.act_asEdition()}
                </Button>
              )}
              <Button {...smaller} disabled={acts.busy} onClick={() => acts.decide.mutate('own')}>
                {m.act_asOwn()}
              </Button>
            </>
          )
        }
        return hand ? null : open(doubts > 0 ? m.act_look() : m.act_lookPublish())
    }
  })()
  return keys === null ? null : <span {...stylex.props(styles.keys)}>{keys}</span>
}

/** the same of one that is still on its way from this browser */
export const UploadState = ({ file }: { readonly file: Upload }) =>
  file.failure === null ? (
    <Pieces
      done={file.done * 12}
      of={12}
      words={m.pending_uploading({ share: Math.round(file.done * 100) })}
    />
  ) : (
    <StateWord tone="bad">{file.failure}</StateWord>
  )

export const UploadActs = ({
  file,
  uploads,
}: {
  readonly file: Upload
  readonly uploads: Uploads
}) =>
  file.failure === null ? null : (
    <span {...stylex.props(styles.keys)}>
      <Button {...small} onClick={() => uploads.again(file.id)}>
        {m.act_tryAgain()}
      </Button>
      <Button {...smaller} onClick={() => uploads.drop(file.id)}>
        {m.act_drop()}
      </Button>
    </span>
  )
