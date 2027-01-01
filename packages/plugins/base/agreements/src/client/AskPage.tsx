'use client'
import { useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import * as stylex from '@stylexjs/stylex'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { useColophon } from '@qualy/ui/screen'
import { openFromSheaf, Sheaf } from '@qualy/ui/sheaf'
import { sheaf } from '@qualy/ui/sheaf/widths.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { sidebarUser } from '@qualy/ui-contract'
import { safeReturnPath } from '@qualy/ui-contract/return-path'
import * as commonMessages from '@qualy/web-i18n/messages'
import { UiSlot, useLeadOn, useLoadFailure } from '@qualy/web-runtime'
import type { OwnAgreement } from './api.ts'
import { Keys } from './Keys.tsx'
import { Told } from './Told.tsx'
import { noTo, useAnswers } from './use-answers.ts'
import * as m from '#messages'

// What somebody is asked before anything else, one thing after another, and
// then on to where they were going. Nothing here is a condition for that: a
// page that could not be read lets them pass as well.
//
// It is written on the sheet they signed in on, made larger, and the page they
// go on to comes out of it.

const styles = stylex.create({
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
    fontSize: { default: 31, [sheaf.hand]: 26 },
    lineHeight: 1.36,
    fontWeight: 600,
    letterSpacing: '-0.028em',
    textWrap: 'balance',
  },
  says: {
    margin: 0,
    marginBlock: {
      default:
        'clamp(5px, calc(var(--sheaf-tall) * 0.01), 9px) clamp(15px, calc(var(--sheaf-tall) * 0.028), 26px)',
      [sheaf.hand]: '7px 18px',
    },
    fontSize: { default: 15.5, [sheaf.hand]: 15 },
    lineHeight: {
      default: 'clamp(24px, calc(var(--sheaf-tall) * 0.029), 27px)',
      [sheaf.hand]: '25px',
    },
    color: tokens.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  note: {
    margin: 0,
    marginBlockStart: {
      default: 'clamp(8px, calc(var(--sheaf-tall) * 0.014), 13px)',
      [sheaf.hand]: 11,
    },
    textAlign: 'center',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  // a phone has the answer where the thumb is, and nothing under it
  colophon: {
    display: { default: 'block', [sheaf.hand]: 'none' },
    marginBlockStart: 'clamp(8px, calc(var(--sheaf-tall) * 0.015), 14px)',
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
  useLeadOn(done ? onward : undefined)

  const one = asked[at] ?? last
  const said = say.isPending || done ? say.variables?.said : undefined
  // what takes the place of this page comes out of it, and only that: leaving it
  // unanswered, or for an address of one's own, is leaving
  const leads = useRef(false)
  useLayoutEffect(() => {
    leads.current = done
  }, [done])
  useLayoutEffect(
    () => () => {
      if (leads.current) openFromSheaf()
    },
    [],
  )
  return (
    <Sheaf
      shape="wide"
      data-testid="agreements-ask"
      waiting={said !== undefined}
      tools={<UiSlot token={sidebarUser} waitForFirstPaint />}
      foot={
        one?.told && (
          <>
            <Keys
              page
              no={said === undefined || said === 'agreed' ? noTo(one) : said}
              saying={said}
              held={done}
              onSay={(to) => say.mutate({ to: one, said: to })}
            />
            <p {...stylex.props(styles.note)}>{m.ask_later()}</p>
            {Colophon !== null && (
              <footer {...stylex.props(styles.colophon)}>
                <Colophon align="center" />
              </footer>
            )}
          </>
        )
      }
    >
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
          <article key={one.code} data-agreement={one.code}>
            {asked.length > 1 && <Steps at={at < 0 ? asked.length - 1 : at} of={asked.length} />}
            <h1 {...stylex.props(styles.title)}>{one.told.title}</h1>
            <p {...stylex.props(styles.says)}>{one.told.says}</p>
            <Told one={one} page />
          </article>
        )}
      </AsyncSection>
    </Sheaf>
  )
}
