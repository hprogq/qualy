import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@qualy/ui/dialog'
import { FolioRise } from '@qualy/ui/folio'
import { Spinner } from '@qualy/ui/spinner'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsBelow } from '@qualy/ui/use-mobile'
import * as commonMessages from '@qualy/web-i18n/messages'
import type { OwnAgreement } from './api.ts'
import { Told } from './Told.tsx'
import * as m from '#messages'

// What one of them is, to be read again, and to be agreed to where that is
// what it was opened for.

const styles = stylex.create({
  says: { display: 'block', lineHeight: '22px', textWrap: 'pretty' },
  risen: {
    margin: 0,
    marginBlockEnd: 16,
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
  },
  wide: { width: '100%', height: 46, fontSize: 15 },
})

export function Look({
  one,
  turning,
  saying,
  onClose,
  onAgree,
}: {
  readonly one: OwnAgreement | undefined
  /** it is to be turned on */
  readonly turning: boolean
  readonly saying: boolean
  readonly onClose: () => void
  readonly onAgree: (one: OwnAgreement) => void
}) {
  const hand = useIsBelow(768)
  const open = one?.told != null
  const agree = one !== undefined && turning && (
    <Button
      disabled={saying}
      onClick={() => onAgree(one)}
      className={hand ? stylex.props(styles.wide).className : undefined}
    >
      {saying && <Spinner aria-hidden />}
      {m.ask_agree()}
    </Button>
  )
  if (hand) {
    return (
      <FolioRise open={open} title={one?.name} onClose={onClose} foot={agree}>
        {one?.told && (
          <>
            <p {...stylex.props(styles.risen)}>{one.told.says}</p>
            <Told told={one.told} />
          </>
        )}
      </FolioRise>
    )
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent restfulFocus size={520}>
        {one?.told && (
          <>
            <DialogHeader>
              <DialogTitle>{one.name}</DialogTitle>
              <DialogDescription>
                <span {...stylex.props(styles.says)}>{one.told.says}</span>
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <Told told={one.told} />
            </DialogBody>
            {agree && (
              <DialogFooter>
                <Button variant="outline" disabled={saying} onClick={onClose}>
                  {commonMessages.action_cancel()}
                </Button>
                {agree}
              </DialogFooter>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
