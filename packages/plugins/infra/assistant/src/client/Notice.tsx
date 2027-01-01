import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  FileSearchIcon,
  HistoryIcon,
  InfoIcon,
  SendIcon,
  ShieldAlertIcon,
  XIcon,
} from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@qualy/ui/dialog'
import { Markdown } from '@qualy/ui/markdown'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { useAbilities } from './access.ts'
import { client } from './api.ts'
import { close, fail } from './acts.ts'
import { IconAct } from './controls.tsx'
import { FEATURE } from './dock.ts'
import { shared } from './shared.styles.ts'

const s = stylex.create({
  tell: { paddingBlock: '4px 20px' },
  lede: {
    margin: 0,
    fontSize: 15,
    lineHeight: '25px',
    color: t.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  tips: {
    margin: 0,
    marginBlockStart: { default: 20, [breakpoints.phone]: 14 },
    padding: 0,
    listStyleType: 'none',
  },
  tip: {
    display: 'grid',
    gridTemplateColumns: '20px minmax(0, 1fr)',
    columnGap: 13,
    rowGap: 2,
    paddingBlock: 13,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: t.divider,
  },
  tipIcon: { marginBlockStart: 2, strokeWidth: 1.7, color: t.surfaceMutedForeground },
  tipName: { margin: 0, fontSize: 15, lineHeight: '24px', fontWeight: 600 },
  tipWords: {
    gridColumn: 2,
    margin: 0,
    fontSize: 14,
    lineHeight: '23px',
    color: t.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  two: {
    display: 'grid',
    flexShrink: 0,
    gridTemplateColumns: '1fr 1fr',
    gap: 9,
    paddingBlock: {
      default: '12px 18px',
      [breakpoints.phone]: '12px max(16px, env(safe-area-inset-bottom))',
    },
    paddingInline: { default: 20, [breakpoints.phone]: 16 },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: t.divider,
  },
  key: {
    height: { default: 40, [breakpoints.phone]: 48 },
    borderRadius: 10,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
  },
  granted: { marginBlockEnd: 4 },
  grantedName: {
    margin: 0,
    marginBlockEnd: 6,
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 400,
    color: t.mutedForeground,
  },
  grant: { display: 'flex', alignItems: 'flex-start', gap: 12, paddingBlock: 7 },
  grantName: { display: 'block', fontWeight: 500 },
  grantReads: {
    display: 'block',
    fontSize: 13,
    lineHeight: '20px',
    color: t.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  back: { height: 30, flexShrink: 0, paddingInline: 11, borderRadius: 8 },
})

/** each tip by what it is about, in the order the gateway gives them */
const TIPS = [SendIcon, ShieldAlertIcon, FileSearchIcon, HistoryIcon]

// What a reader should know before the first use, and again from the menu,
// where the abilities they have allowed can also be taken back.
export function Notice({
  first = false,
  tips,
  starting = false,
  onStart,
}: {
  first?: boolean
  tips: readonly { title: string; body: string; link: string | null }[]
  starting?: boolean
  onStart?: () => void
}) {
  return (
    <>
      {first && (
        <header data-sheet-grab="" {...stylex.props(shared.head)}>
          <h2 {...stylex.props(shared.title, shared.grow)} style={{ paddingInlineStart: 8 }}>
            {m.notice()}
          </h2>
          <IconAct label={m.close()} onPress={close}>
            <XIcon size={18} />
          </IconAct>
        </header>
      )}
      <div
        {...(first ? {} : { 'data-tall': '' })}
        data-testid="assistant-notice"
        {...stylex.props(shared.body)}
      >
        <div {...stylex.props(s.tell)}>
          {first ? <p {...stylex.props(s.lede)}>{m.noticeIntro()}</p> : <Granted />}
          <ul {...stylex.props(s.tips)}>
            {tips.map((tip, at) => {
              const Mark = TIPS[at] ?? InfoIcon
              return (
                <li key={tip.title} {...stylex.props(s.tip)}>
                  <Mark size={18} aria-hidden {...stylex.props(s.tipIcon)} />
                  <h3 {...stylex.props(s.tipName)}>{tip.title}</h3>
                  <p {...stylex.props(s.tipWords)}>
                    {tip.link === null ? tip.body : <Linked body={tip.body} words={tip.link} />}
                  </p>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
      {first && (
        <div {...stylex.props(s.two)}>
          <Button variant="outline" {...stylex.props(s.key)} onClick={close}>
            {m.later()}
          </Button>
          <Button disabled={starting} {...stylex.props(s.key)} onClick={onStart}>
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
        {...stylex.props(shared.link)}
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
  const abilities = useAbilities()
  const api = useApi(client).assistant
  const list = useList()
  const revoke = useApiMutation({
    mutationFn: (code: string) => api.withholdAbility({ params: { code } }),
    onError: fail,
    onSettled: () => abilities.refetch(),
  })
  const allowed = abilities.data?.allowed ?? []
  if (allowed.length === 0) return null
  return (
    <section data-testid="assistant-allowed" {...stylex.props(s.granted)}>
      <h3 {...stylex.props(s.grantedName)}>{m.allowedTitle()}</h3>
      {allowed.map((x) => (
        <div key={x.code} {...stylex.props(s.grant)}>
          <span {...stylex.props(shared.grow)}>
            <span {...stylex.props(s.grantName)}>{x.name}</span>
            <span {...stylex.props(s.grantReads)}>{m.allowedReads({ data: list(x.data) })}</span>
          </span>
          <Button
            size="sm"
            variant="outline"
            aria-label={m.revokeName({ name: x.name })}
            disabled={revoke.isPending}
            {...stylex.props(s.back)}
            onClick={() => revoke.mutate(x.code)}
          >
            {m.revoke()}
          </Button>
        </div>
      ))}
    </section>
  )
}
