import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronLeftIcon, XIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@qualy/ui/dialog'
import { Markdown } from '@qualy/ui/markdown'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { useCapabilities } from './access.ts'
import { client } from './api.ts'
import { close, fail, icon } from './controls.tsx'
import { FEATURE } from './dock.ts'
import { shared } from './shared.styles.ts'

const s = stylex.create({
  lede: { margin: 0, marginBottom: 18 },
  tips: { display: 'flex', flexDirection: 'column', gap: 18, margin: 0, padding: 0 },
  tip: { display: 'flex', flexDirection: 'column', gap: 3, listStyleType: 'none' },
  tipTitle: { margin: 0, fontSize: 14, fontWeight: 600 },
  tipBody: { margin: 0, lineHeight: 1.7, color: t.surfaceMutedForeground },
  tipLink: {
    display: 'inline',
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: t.foreground,
    font: 'inherit',
    textAlign: 'start',
    textDecorationLine: 'underline',
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
  footKey: { flex: '1 1 0' },
  granted: { display: 'flex', flexDirection: 'column', marginBottom: 24 },
  grantedTitle: { margin: 0, fontSize: 12, fontWeight: 500, color: t.mutedForeground },
  grant: {
    gap: 12,
    paddingBlock: 10,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: t.divider,
  },
  grantData: { fontSize: 13, lineHeight: 1.5, color: t.surfaceMutedForeground },
  foot: {
    flexShrink: 0,
    justifyContent: 'flex-end',
    gap: 8,
    paddingBlock: 12,
    paddingInline: 16,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: t.border,
  },
})

// What a reader should know before the first use, and again from the menu,
// where the abilities they have allowed can also be taken back.
export function Notice({
  first,
  tips,
  starting,
  onBack,
  onStart,
}: {
  first: boolean
  tips: readonly { title: string; body: string; link: string | null }[]
  starting: boolean
  onBack: () => void
  onStart: () => void
}) {
  return (
    <>
      <div {...stylex.props(shared.row, shared.head, !first && shared.headBack)}>
        {!first && icon(m.backChat(), <ChevronLeftIcon size={20} />, onBack)}
        <strong {...stylex.props(shared.grow, shared.title)}>
          {first ? m.notice() : m.info()}
        </strong>
        {first && icon(m.close(), <XIcon size={18} />, close)}
      </div>
      <div {...stylex.props(shared.scroll)} data-testid="assistant-notice">
        {first ? <p {...stylex.props(s.lede)}>{m.noticeIntro()}</p> : <Granted />}
        <ul {...stylex.props(s.tips)}>
          {tips.map((tip) => (
            <li key={tip.title} {...stylex.props(s.tip)}>
              <h2 {...stylex.props(s.tipTitle)}>{tip.title}</h2>
              <p {...stylex.props(s.tipBody)}>
                {tip.link === null ? tip.body : <Linked body={tip.body} words={tip.link} />}
              </p>
            </li>
          ))}
        </ul>
      </div>
      {first && (
        <div {...stylex.props(shared.row, s.foot)}>
          <Button variant="outline" {...stylex.props(s.footKey)} onClick={close}>
            {m.later()}
          </Button>
          <Button disabled={starting} {...stylex.props(s.footKey)} onClick={onStart}>
            {m.start()}
          </Button>
        </div>
      )}
    </>
  )
}

/** a tip whose own words open what they name: who runs this and where data goes */
function Linked({ body, words }: { body: string; words: string }) {
  const query = useApiQuery(client)
  const [open, show] = useState(false)
  // read before the dialog is opened, so it comes up at the height it keeps
  const read = useQuery({
    ...query.llmFeatures.deployment.queryOptions({ params: { code: FEATURE } }),
    enabled: false,
    retry: false,
  })
  const at = body.indexOf(words)
  if (at < 0) return body
  return (
    <>
      {body.slice(0, at)}
      <button
        type="button"
        disabled={read.isFetching}
        {...stylex.props(s.tipLink)}
        onClick={() => void read.refetch().then((x) => (x.isSuccess ? show(true) : fail()))}
      >
        {words}
      </button>
      {body.slice(at + words.length)}
      <Dialog open={open} onOpenChange={show}>
        <DialogContent size="42rem" restfulFocus>
          <DialogHeader>
            <DialogTitle>{read.data?.title}</DialogTitle>
          </DialogHeader>
          <DialogBody data-testid="assistant-deployment">
            <Markdown variant="document">{read.data?.body ?? ''}</Markdown>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** the abilities this reader has allowed; taking one back makes the assistant ask again */
function Granted() {
  const capabilities = useCapabilities()
  const api = useApi(client).assistant
  const list = useList()
  const revoke = useApiMutation({
    mutationFn: (code: string) => api.revokeCapability({ params: { code } }),
    onError: fail,
    onSettled: () => capabilities.refetch(),
  })
  const allowed = capabilities.data?.allowed ?? []
  if (allowed.length === 0) return null
  return (
    <section {...stylex.props(s.granted)} data-testid="assistant-allowed">
      <h2 {...stylex.props(s.grantedTitle)}>{m.allowedTitle()}</h2>
      {allowed.map((x) => (
        <div key={x.code} {...stylex.props(shared.row, s.grant)}>
          <span {...stylex.props(shared.chipWords, shared.grow)}>
            <span {...stylex.props(shared.label)}>{x.name}</span>
            <span {...stylex.props(s.grantData)}>{m.allowedReads({ data: list(x.data) })}</span>
          </span>
          <Button
            size="sm"
            variant="outline"
            aria-label={m.revokeName({ name: x.name })}
            disabled={revoke.isPending}
            onClick={() => revoke.mutate(x.code)}
          >
            {m.revoke()}
          </Button>
        </div>
      ))}
    </section>
  )
}
