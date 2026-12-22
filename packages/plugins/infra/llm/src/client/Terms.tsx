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
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import * as m from '#messages'

// Terms, drawn as the server wrote them. What is confirmed is what was on
// the screen, so the text is the one the confirmation will keep and nothing
// here rewords it.

const styles = stylex.create({
  text: { fontSize: 14 },
  // a line of its own between the terms and the keys, from edge to edge
  // of the panel (24 is the panel's own inset)
  own: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 'auto',
    minHeight: 45,
    marginInline: -24,
    marginBlockEnd: -12,
    paddingInline: 24,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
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

/** one ability's terms open on its name, which the dialog's title has said */
const underTitle = (body: string) =>
  body.match(/^#{2,3} /gmu)?.length === 1 ? body.replace(/^#{2,3} .*\n+/u, '') : body

/** the agreement in full, and after it the terms of the abilities opened under it */
const together = (kept: readonly { readonly body: string }[]) => {
  const agreement = kept.filter((x) => isAgreement(x.body))
  const abilities = kept.filter((x) => !isAgreement(x.body))
  return [
    ...agreement.map((x) => x.body),
    ...(agreement.length > 0 && abilities.length > 0 ? [`## ${m.terms_abilities()}`] : []),
    ...abilities.map((x) => x.body),
  ].join('\n\n')
}

export function TermsText({ children }: { children: string }) {
  return (
    <Markdown variant="document" xstyle={styles.text}>
      {children}
    </Markdown>
  )
}

export function Declaration({
  checked,
  own = false,
  onChange,
  children,
}: {
  checked: boolean
  /** on a line of its own rather than beside the keys */
  own?: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
}) {
  return (
    <label {...stylex.props(styles.agree, own && styles.own)}>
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
  const long = isAgreement(body)
  const word = (
    <Declaration checked={agreed} own={!long} onChange={agree}>
      {declaration}
    </Declaration>
  )
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent size={long ? '50rem' : '28.75rem'} restfulFocus showCloseButton={long}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogBody data-testid="ai-terms">
          <TermsText>{long ? body : underTitle(body)}</TermsText>
        </DialogBody>
        {!long && word}
        <DialogFooter>
          {long && word}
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
        <TermsText>{together(snapshot.data ?? [])}</TermsText>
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
