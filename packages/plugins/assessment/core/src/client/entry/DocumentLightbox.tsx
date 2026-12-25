import * as stylex from '@stylexjs/stylex'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@qualy/ui/dialog'
import { Spinner } from '@qualy/ui/spinner'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useDocument } from './use-document.ts'
import * as m from '#messages'

// A document read where it stands, in the browser's own sandboxed viewer
// (use-document.ts). Esc closes it, like the photo viewer.

const styles = stylex.create({
  panel: {
    display: 'flex',
    height: '85vh',
    flexDirection: 'column',
    gap: 12,
  },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    paddingRight: 32,
    fontSize: 14,
    lineHeight: '1.25rem',
  },
  waiting: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  spinner: {
    width: 24,
    height: 24,
  },
  frame: {
    minHeight: 0,
    width: '100%',
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    borderRadius: tokens.radiusLg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
  },
})

export function DocumentLightbox({
  href,
  mime,
  renew,
  name,
  onClose,
}: {
  href: string
  mime: string
  renew: () => Promise<string | null>
  name: string
  onClose: () => void
}) {
  const shown = useDocument({ href, mime, renew })

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="64rem" xstyle={styles.panel}>
        <DialogHeader>
          <DialogTitle {...stylex.props(styles.name)}>{name}</DialogTitle>
        </DialogHeader>
        {shown.kind !== 'ready' ? (
          <div {...stylex.props(styles.waiting)}>
            {shown.kind === 'failed' ? (
              <p role="status">{m.entry_previewFailed()}</p>
            ) : (
              <Spinner className={stylex.props(styles.spinner).className} />
            )}
          </div>
        ) : (
          <iframe src={shown.url} title={name} {...stylex.props(styles.frame)} />
        )}
      </DialogContent>
    </Dialog>
  )
}
