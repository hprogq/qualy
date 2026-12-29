'use client'
import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@qualy/ui/dialog'
import { Markdown } from '@qualy/ui/markdown'
import { waveAt, Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { llmApi } from './api.ts'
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
    paddingBlock: 10,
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
  waits: { cursor: 'default', fontWeight: 400, color: tokens.mutedForeground },
  title: { lineHeight: '34px', marginBlockEnd: 14 },
  line: { fontSize: 14, lineHeight: '26px' },
  whole: { margin: 0, marginBlockEnd: 12, fontSize: 15, lineHeight: '22px', fontWeight: 600 },
})

/** an agreement is read across a page; one ability's terms are a few lines */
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
  disabled = false,
  onChange,
  children,
}: {
  checked: boolean
  /** on a line of its own rather than beside the keys */
  own?: boolean
  /** there is nothing on the screen yet to give one's word for */
  disabled?: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
}) {
  return (
    <label {...stylex.props(styles.agree, own && styles.own, disabled && styles.waits)}>
      <Checkbox
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
        data-testid="ai-declaration"
      />
      <span>{children}</span>
    </label>
  )
}

/** the terms of some abilities, to be read and confirmed: nothing is until the box is ticked */
export function TermsDialog({
  open,
  title,
  says,
  first,
  body,
  declaration,
  action,
  pending,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  /** why it is read once more */
  says?: string
  /** what is to be seen before all of it */
  first?: ReactNode
  body: string
  declaration: string
  action: string
  pending: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  // given under one text: another one put in its place has nobody's word yet
  const [agreed, agree] = useState<string | null>(null)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="30rem" restfulFocus showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {says && <DialogDescription>{says}</DialogDescription>}
        </DialogHeader>
        <DialogBody data-testid="ai-terms">
          {first}
          <section>
            {first && <h3 {...stylex.props(styles.whole)}>{m.review_whole()}</h3>}
            <TermsText>{underTitle(body)}</TermsText>
          </section>
        </DialogBody>
        <Declaration own checked={agreed === body} onChange={(on) => agree(on ? body : null)}>
          {declaration}
        </Declaration>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {m.ai_cancel()}
          </Button>
          <Button disabled={agreed !== body || pending} onClick={onConfirm}>
            {action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** terms one record kept, word for word, to be read and nothing more */
export function ReadDialog({
  terms,
  onClose,
}: {
  terms: { readonly title: string; readonly id: string } | null
  onClose: () => void
}) {
  const query = useApiQuery(llmApi)
  const failures = useLoadFailure()
  // what it was about stays in it while it goes away
  const shown = useLingering(terms)
  const kept = useQuery({
    ...query.llmFeatures.snapshot.queryOptions({ params: { id: shown?.id ?? '' } }),
    enabled: shown !== null,
    // a record does not change once it is written
    staleTime: Infinity,
  })
  return (
    <Dialog open={terms !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="50rem" restfulFocus>
        <DialogHeader>
          <DialogTitle>{shown?.title}</DialogTitle>
        </DialogHeader>
        <DialogBody data-testid="ai-reading">
          <AsyncSection
            pending={kept.isPending}
            error={kept.isError ? failures.of(kept.error) : null}
            retrying={kept.isFetching}
            loadingLabel={m.ai_loading()}
            retryLabel={m.ai_retry()}
            onRetry={() => void kept.refetch()}
            skeleton={
              <div aria-hidden>
                <Words w={268} h={18} xstyle={styles.title} />
                {['92%', '97%', '64%', '88%', '95%', '93%', '38%', '90%', '96%'].map((w, at) => (
                  <Words key={w} w={w} xstyle={[styles.line, waveAt(at)]} />
                ))}
              </div>
            }
          >
            <TermsText>{together(kept.data ?? [])}</TermsText>
          </AsyncSection>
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
