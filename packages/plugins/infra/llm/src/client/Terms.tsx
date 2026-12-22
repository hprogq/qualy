'use client'
import { useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { AsyncSection } from '@qualy/ui/admin'
import { Markdown } from '@qualy/ui/markdown'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@qualy/ui/dialog'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { llmApi } from './api.ts'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import * as m from '#messages'

// Terms, drawn as the server wrote them. What is confirmed is what was on
// the screen, so the text is the one the confirmation will keep and nothing
// here rewords it.

const styles = stylex.create({
  text: { fontSize: 14 },
  agree: {
    display: 'flex',
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 220, [breakpoints.phone]: '100%' },
    alignItems: 'center',
    gap: 10,
    minHeight: 36,
    cursor: 'pointer',
  },
})

/** an agreement is read across a page; one ability's terms are three lines */
const isAgreement = (body: string) => body.startsWith('# ')

export function TermsText({ children }: { children: string }) {
  return (
    <Markdown variant="document" xstyle={styles.text}>
      {children}
    </Markdown>
  )
}

export function Declaration({
  checked,
  onChange,
  children,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
}) {
  return (
    <label {...stylex.props(styles.agree)}>
      <Checkbox checked={checked} onCheckedChange={onChange} data-testid="ai-declaration" />
      <span>{children}</span>
    </label>
  )
}

/** terms to be read and confirmed: nothing is confirmed until the box is ticked */
export function TermsDialog({
  title,
  body,
  declaration,
  action,
  pending,
  onConfirm,
  onClose,
}: {
  title: string
  body: string
  declaration: string
  action: string
  pending: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  const [agreed, agree] = useState(false)
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent size={isAgreement(body) ? '50rem' : '30rem'} restfulFocus>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogBody data-testid="ai-terms">
          <TermsText>{body}</TermsText>
        </DialogBody>
        <DialogFooter>
          <Declaration checked={agreed} onChange={agree}>
            {declaration}
          </Declaration>
          <Button variant="outline" onClick={onClose}>
            {m.ai_cancel()}
          </Button>
          <Button disabled={!agreed || pending} onClick={onConfirm}>
            {action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** the terms one change record kept, word for word */
export function SnapshotText({ id }: { id: string }) {
  const query = useApiQuery(llmApi)
  const failures = useLoadFailure()
  const snapshot = useQuery(query.llmFeatures.snapshot.queryOptions({ params: { id } }))
  return (
    <AsyncSection
      pending={snapshot.isPending}
      error={snapshot.isError ? failures.of(snapshot.error) : null}
      loadingLabel={m.ai_loading()}
      retryLabel={m.ai_retry()}
      onRetry={() => void snapshot.refetch()}
    >
      <div data-testid="ai-snapshot">
        {snapshot.data?.map((x) => (
          <TermsText key={x.id}>{x.body}</TermsText>
        ))}
      </div>
    </AsyncSection>
  )
}

/** what there is to read: the text a record kept, or one the server just wrote */
export type Readable = { readonly title: string } & (
  | { readonly id: string }
  | { readonly body: string }
)

/** terms to be read and nothing more */
export function ReadDialog({ terms, onClose }: { terms: Readable; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="50rem" restfulFocus>
        <DialogHeader>
          <DialogTitle>{terms.title}</DialogTitle>
        </DialogHeader>
        <DialogBody data-testid="ai-reading">
          {'id' in terms ? <SnapshotText id={terms.id} /> : <TermsText>{terms.body}</TermsText>}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {m.ai_close()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
