import { useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@qualy/ui/dialog'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Keys } from './Keys.tsx'
import { askedOf, noTo } from './asked-words.ts'
import { Told } from './Told.tsx'
import { useAnswers } from './use-answers.ts'
import * as m from '#messages'

const styles = stylex.create({
  title: { display: 'block', fontSize: 18, lineHeight: '26px', fontWeight: 600 },
  says: { display: 'block', lineHeight: '22px', textWrap: 'pretty' },
  foot: { flexShrink: 0 },
  note: {
    margin: 0,
    marginBlockStart: 12,
    textAlign: 'center',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
})

/** how long a window takes to leave, and the page under it to be reached again */
const GONE = 200

/**
 * What is to be answered, over whichever page is open. There is no way round
 * it but an answer, and either answer gives the page back as it was.
 */
export default function AskDialog({
  now,
}: {
  /** the reader is in the middle of nothing */
  readonly now: boolean
}) {
  const { read, say } = useAnswers()
  const one = read.isFetching ? undefined : read.data?.agreements.find(({ lapsed }) => lapsed)
  const [open, setOpen] = useState(false)
  const before = useRef<Element | null>(null)
  useEffect(() => {
    if (open || !now || one?.told == null) return
    before.current = document.activeElement
    setOpen(true)
  }, [open, now, one])
  // everything is answered; a list that is only being read again says nothing yet
  const over = open && !read.isFetching && !say.isPending && one === undefined
  useEffect(() => {
    if (over) setOpen(false)
  }, [over])
  useEffect(() => {
    const at = before.current
    if (open || at === null) return
    before.current = null
    const back = setTimeout(() => {
      const nowhere = document.activeElement === null || document.activeElement === document.body
      if (nowhere && at instanceof HTMLElement && at.isConnected) at.focus({ preventScroll: true })
    }, GONE)
    return () => clearTimeout(back)
  }, [open])
  const [shown, setShown] = useState(one)
  if (one !== undefined && one !== shown) setShown(one)

  return (
    // neither Escape nor a press beside it ends it
    <Dialog open={open} onOpenChange={() => {}}>
      <DialogContent showCloseButton={false} restfulFocus size={520} data-testid="agreements-over">
        {shown?.told && (
          <>
            <DialogHeader>
              <DialogTitle>
                <span {...stylex.props(styles.title)}>{askedOf(shown).title}</span>
              </DialogTitle>
              <DialogDescription>
                <span {...stylex.props(styles.says)}>{askedOf(shown).says}</span>
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <Told one={shown} />
            </DialogBody>
            <div {...stylex.props(styles.foot)}>
              <Keys
                no={noTo(shown)}
                saying={say.isPending ? say.variables.said : undefined}
                onSay={(said) => say.mutate({ to: shown, said })}
              />
              <p {...stylex.props(styles.note)}>{m.ask_later()}</p>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
