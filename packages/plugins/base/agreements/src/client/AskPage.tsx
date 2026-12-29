'use client'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import * as stylex from '@stylexjs/stylex'
import { Wordmark } from '@qualy/brand/wordmark'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { useColophon } from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { sidebarUser } from '@qualy/ui-contract'
import { safeReturnPath } from '@qualy/ui-contract/return-path'
import * as commonMessages from '@qualy/web-i18n/messages'
import { UiSlot, useLoadFailure } from '@qualy/web-runtime'
import type { OwnAgreement } from './api.ts'
import { Keys } from './Keys.tsx'
import { askedOf, noTo } from './asked-words.ts'
import { Told } from './Told.tsx'
import { useAnswers } from './use-answers.ts'
import * as m from '#messages'

// What somebody is asked before anything else, one thing after another, and
// then on to where they were going. Nothing here is a condition for that: a
// page that could not be read lets them pass as well.

const styles = stylex.create({
  page: {
    display: 'flex',
    minHeight: '100dvh',
    flexDirection: 'column',
    color: tokens.foreground,
    backgroundColor: tokens.background,
  },
  bar: {
    display: 'flex',
    height: layout.topBarHeight,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
  },
  // in the middle of what is left, a little above it
  body: {
    display: 'flex',
    flexGrow: 1,
    flexDirection: 'column',
    alignItems: 'center',
    paddingBlock: { default: '32px 72px', [breakpoints.phone]: '28px 0' },
    paddingInline: layout.pageGutter,
  },
  column: {
    display: 'flex',
    width: '100%',
    maxWidth: { default: 560, [breakpoints.phone]: 'none' },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
    flexDirection: 'column',
    marginBlock: { default: 'auto', [breakpoints.phone]: 0 },
  },
  steps: { display: 'flex', gap: 3, marginBlockEnd: 22 },
  step: {
    width: 16,
    height: 9,
    borderRadius: 1.5,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 16%, transparent)`,
  },
  stepPast: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 48%, transparent)` },
  stepNow: { backgroundColor: tokens.foreground },
  title: {
    margin: 0,
    fontSize: { default: 26, [breakpoints.phone]: 24 },
    lineHeight: { default: '36px', [breakpoints.phone]: '34px' },
    fontWeight: 600,
    letterSpacing: '-0.02em',
    textWrap: 'balance',
  },
  says: {
    margin: 0,
    marginBlock: '8px 22px',
    fontSize: { default: 15, [breakpoints.phone]: 16 },
    lineHeight: { default: '25px', [breakpoints.phone]: '26px' },
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
  },
  // on a phone the answer is where a thumb is, however much there is to read
  foot: {
    position: { default: 'static', [breakpoints.phone]: 'sticky' },
    insetBlockEnd: 0,
    marginBlockStart: { default: 28, [breakpoints.phone]: 'auto' },
    marginInline: { default: 0, [breakpoints.phone]: `calc(-1 * ${layout.pageGutter})` },
    paddingBlock: {
      default: 0,
      [breakpoints.phone]: '10px max(12px, env(safe-area-inset-bottom))',
    },
    paddingInline: { default: 0, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: { default: 0, [breakpoints.phone]: 1 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    backgroundColor: { default: 'transparent', [breakpoints.phone]: tokens.surface },
  },
  // the last fact and the keys are never one heap
  read: { paddingBlockEnd: { default: 0, [breakpoints.phone]: 24 } },
  note: {
    margin: 0,
    marginBlockStart: { default: 14, [breakpoints.phone]: 8 },
    textAlign: 'center',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  colophon: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    flexShrink: 0,
    paddingBlockEnd: 20,
  },
})

const SENTINEL = 'https://qualy.invalid'

/** where they were going, with the part of the address no server is told of; home for nowhere */
const useOnward = (): string => {
  const [params] = useSearchParams()
  const { pathname, hash } = useLocation()
  const next = safeReturnPath(params.get('next'))
  if (next === undefined || new URL(next, SENTINEL).pathname === pathname) return '/'
  return next.includes('#') ? next : `${next}${hash}`
}

const codesDue = (all: readonly OwnAgreement[]) =>
  all.filter(({ due }) => due).map(({ code }) => code)

function Steps({ at, of }: { readonly at: number; readonly of: number }) {
  return (
    <div
      role="img"
      aria-label={m.ask_step({ at: String(at + 1), of: String(of) })}
      {...stylex.props(styles.steps)}
    >
      {Array.from({ length: of }, (_, step) => (
        <span
          key={step}
          {...stylex.props(
            styles.step,
            step < at && styles.stepPast,
            step === at && styles.stepNow,
          )}
        />
      ))}
    </div>
  )
}

export default function AskPage() {
  const { read, say } = useAnswers()
  const failures = useLoadFailure()
  const navigate = useNavigate()
  const onward = useOnward()
  const Colophon = useColophon()
  const all = read.data?.agreements
  // what there was to answer when the page opened: what is answered since
  // stays counted, and stays on screen until the next page takes its place
  const [codes, setCodes] = useState(() => (all === undefined ? undefined : codesDue(all)))
  if (codes === undefined && all !== undefined) setCodes(codesDue(all))
  const asked = (codes ?? []).flatMap((code) => all?.find((one) => one.code === code) ?? [])
  const at = asked.findIndex(({ due }) => due)
  const done = codes !== undefined && at < 0
  const [last, setLast] = useState<OwnAgreement>()
  if (at >= 0 && asked[at] !== last) setLast(asked[at])
  useEffect(() => {
    if (done) void navigate(onward, { replace: true })
  }, [done, navigate, onward])

  const one = asked[at] ?? last
  const said = say.isPending || done ? say.variables?.said : undefined
  return (
    <div data-testid="agreements-ask" {...stylex.props(styles.page)}>
      <header {...stylex.props(styles.bar)}>
        <Wordmark height={14} title="Qualy" />
        <UiSlot token={sidebarUser} waitForFirstPaint />
      </header>
      <main {...stylex.props(styles.body)}>
        <div {...stylex.props(styles.column)}>
          <AsyncSection
            framed
            pending={all === undefined && !read.isError}
            error={read.isError && all === undefined ? failures.of(read.error) : null}
            errorAction={
              <Button variant="outline" onClick={() => void navigate(onward, { replace: true })}>
                {m.ask_skip()}
              </Button>
            }
            retrying={read.isFetching}
            loadingLabel={commonMessages.state_loading()}
            retryLabel={commonMessages.action_retry()}
            onRetry={() => void read.refetch()}
          >
            {one?.told && (
              <>
                <article key={one.code} data-agreement={one.code} {...stylex.props(styles.read)}>
                  {asked.length > 1 && (
                    <Steps at={at < 0 ? asked.length - 1 : at} of={asked.length} />
                  )}
                  <h1 {...stylex.props(styles.title)}>{askedOf(one).title}</h1>
                  <p {...stylex.props(styles.says)}>{askedOf(one).says}</p>
                  <Told one={one} />
                </article>
                <div {...stylex.props(styles.foot)}>
                  <Keys
                    no={said === undefined || said === 'agreed' ? noTo(one) : said}
                    saying={said}
                    held={done}
                    onSay={(to) => say.mutate({ to: one, said: to })}
                  />
                  <p {...stylex.props(styles.note)}>{m.ask_later()}</p>
                </div>
              </>
            )}
          </AsyncSection>
        </div>
      </main>
      {Colophon !== null && (
        <footer {...stylex.props(styles.colophon)}>
          <Colophon align="center" />
        </footer>
      )}
    </div>
  )
}
