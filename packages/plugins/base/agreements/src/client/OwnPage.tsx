'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FileCheckIcon } from 'lucide-react'
import { AsyncSection, ConfirmDialog } from '@qualy/ui/admin'
import { AiMark } from '@qualy/ui/ai-mark'
import { FolioBody, FolioHead, FolioPage, FolioPart, FolioSheet } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { NamedIcon } from '@qualy/ui/named-icon'
import { Nothing } from '@qualy/ui/nothing'
import { Bone, waveAt, Words } from '@qualy/ui/outline'
import { Dot } from '@qualy/ui/screen'
import { Switch } from '@qualy/ui/switch'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { ScreenFill, useLoadFailure, usePageTitle } from '@qualy/web-runtime'
import { useWhen } from '@qualy/web-runtime/when'
import type { OwnAgreement } from './api.ts'
import { Look } from './Look.tsx'
import { useAnswers } from './use-answers.ts'
import * as m from '#messages'

// Everything the reader said yes or no to, and how to say otherwise. Turning
// one on shows once more what it is; turning one off says what ends with it.
// One that has more to it than they agreed to says that, and opens on it.

const styles = stylex.create({
  part: { maxWidth: 820 },
  line: {
    display: 'grid',
    gridTemplateColumns: '20px minmax(0, 1fr) auto',
    minHeight: 60,
    alignItems: 'center',
    columnGap: 14,
    paddingBlock: 10,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  glyph: { display: 'grid', width: 20, height: 20, placeItems: 'center' },
  icon: { width: 18, height: 18, color: tokens.mutedForeground },
  words: { minWidth: 0, overflowWrap: 'anywhere' },
  name: { display: 'block', fontWeight: 600 },
  under: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 14,
    fontSize: 13,
    lineHeight: { default: '19px', [breakpoints.phone]: '21px' },
    color: tokens.mutedForeground,
  },
  news: { display: 'inline-flex', alignItems: 'center', gap: 6 },
})

/** the mark of what it is: a drawing by its name, or the mark of what a model does */
const Glyph = ({ icon }: { readonly icon: string }) =>
  icon === 'ai' ? (
    <AiMark size={18} />
  ) : (
    <NamedIcon name={icon} className={stylex.props(styles.icon).className} />
  )

/** there is something in it that the reader answered before, or did not agree to when it came */
const hasNews = ({ answer, due, told }: OwnAgreement) =>
  told !== null && (answer === 'kept' || (answer !== null && due))

function Line({
  one,
  onLook,
  onTurn,
}: {
  readonly one: OwnAgreement
  readonly onLook: () => void
  readonly onTurn: (on: boolean) => void
}) {
  const when = useWhen()
  const at = one.answeredAt === null ? '' : when.moment(Date.parse(one.answeredAt))
  return (
    <div data-agreement={one.code} data-on={one.holds} {...stylex.props(styles.line)}>
      <span aria-hidden {...stylex.props(styles.glyph)}>
        <Glyph icon={one.icon} />
      </span>
      <span {...stylex.props(styles.words)}>
        <span {...stylex.props(styles.name)}>{one.name}</span>
        <span {...stylex.props(styles.under)}>
          {hasNews(one) ? (
            <span {...stylex.props(styles.news)}>
              <Dot tone="warn" />
              <button type="button" onClick={onLook} {...stylex.props(linkStyles.link)}>
                {m.own_news()}
              </button>
            </span>
          ) : (
            <>
              <span>
                {one.answer === null
                  ? m.own_open()
                  : one.answer === 'declined'
                    ? m.own_declined({ at })
                    : m.own_agreed({ at })}
              </span>
              {one.told !== null && (
                <button type="button" onClick={onLook} {...stylex.props(linkStyles.link)}>
                  {m.own_look()}
                </button>
              )}
            </>
          )}
        </span>
      </span>
      <Switch
        checked={one.holds}
        aria-label={one.name}
        disabled={one.told === null && !one.holds}
        onCheckedChange={onTurn}
      />
    </div>
  )
}

export default function OwnPage() {
  usePageTitle(m.title())
  const { read, say } = useAnswers()
  const failures = useLoadFailure()
  const all = read.data?.agreements
  const [look, setLook] = useState<string>()
  const [leaving, setLeaving] = useState<string>()
  const seen = all?.find(({ code }) => code === look)
  const left = all?.find(({ code }) => code === leaving)
  return (
    <>
      <ScreenFill />
      <FolioPage title={m.title()} opened="">
        <FolioSheet>
          <FolioHead ruled page={m.title()} title={m.title()} />
          <FolioBody data-testid="agreements-own">
            <AsyncSection
              pending={all === undefined && !read.isError}
              error={read.isError && all === undefined ? failures.of(read.error) : null}
              retrying={read.isFetching}
              headingLevel={3}
              loadingLabel={commonMessages.state_loading()}
              retryLabel={commonMessages.action_retry()}
              onRetry={() => void read.refetch()}
              skeleton={
                <FolioPart name={m.own_optional()}>
                  <div aria-hidden {...stylex.props(styles.line, styles.part, waveAt(0))}>
                    <Bone w={18} h={18} />
                    <span {...stylex.props(styles.words)}>
                      <Words w={96} xstyle={styles.name} />
                      <Words w={164} h={9} xstyle={styles.under} />
                    </span>
                    <Bone w={36} h={20} />
                  </div>
                </FolioPart>
              }
            >
              {all?.length === 0 ? (
                <Nothing icon={FileCheckIcon} title={m.own_none()} />
              ) : (
                <FolioPart name={m.own_optional()} last>
                  <div {...stylex.props(styles.part)}>
                    {all?.map((one) => (
                      <Line
                        key={one.code}
                        one={one}
                        onLook={() => setLook(one.code)}
                        onTurn={(turnedOn) => (turnedOn ? setLook : setLeaving)(one.code)}
                      />
                    ))}
                  </div>
                </FolioPart>
              )}
            </AsyncSection>
          </FolioBody>
        </FolioSheet>
      </FolioPage>
      <Look
        one={seen}
        saying={say.isPending}
        onClose={() => setLook(undefined)}
        onAgree={(to) =>
          say.mutate({ to, said: 'agreed' }, { onSuccess: () => setLook(undefined) })
        }
      />
      <ConfirmDialog
        open={left !== undefined}
        title={m.own_turnOff({ name: left?.name ?? '' })}
        {...(left?.told ? { description: left.told.ends } : {})}
        confirmLabel={m.own_off()}
        cancelLabel={commonMessages.action_cancel()}
        pending={say.isPending}
        onCancel={() => setLeaving(undefined)}
        onConfirm={() =>
          left !== undefined &&
          say.mutate({ to: left, said: 'declined' }, { onSuccess: () => setLeaving(undefined) })
        }
      />
    </>
  )
}
