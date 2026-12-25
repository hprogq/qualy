'use client'
import * as stylex from '@stylexjs/stylex'
import { useWhen } from '@qualy/plugin-assessment/client/round'
import type { StageFollowerContext } from '@qualy/plugin-assessment/surfaces'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { publicationApi } from './api.ts'
import { followingRead } from './reads.ts'
import { StateMark } from './StateMark.tsx'

// The publications that are on show for as long as a stage lasts, wherever
// that stage is arranged: under it on the chart, beside its settings, and, as
// it is about to move or go away, what becomes of them.

const styles = stylex.create({
  bar: {
    display: 'block',
    containerType: 'inline-size',
    height: 18,
    marginBlockEnd: 6,
    borderRadius: 6,
    fontSize: 12,
    lineHeight: '18px',
    textDecorationLine: 'none',
    outline: 'none',
    color: tokens.warningForeground,
    backgroundColor: {
      default: `color-mix(in oklab, ${tokens.warning} 20%, ${tokens.surface})`,
      ':hover': `color-mix(in oklab, ${tokens.warning} 30%, ${tokens.surface})`,
    },
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  // where the stage is too short on the chart to hold a word, the bar says it alone
  barName: {
    display: { default: 'block', '@container (max-width: 40px)': 'none' },
    paddingInline: 8,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  heading: {
    margin: 0,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '20px',
    fontWeight: 500,
  },
  card: {
    display: 'block',
    marginBlockStart: 6,
    paddingBlock: 9,
    paddingInline: 12,
    borderRadius: 9,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'none',
    outline: 'none',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
  },
  name: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    fontSize: 14,
    lineHeight: '22px',
    fontWeight: 500,
    color: tokens.foreground,
  },
  line: { display: 'block', wordBreak: 'keep-all' },
  told: {
    marginBlockStart: 12,
    paddingBlock: 10,
    paddingInline: 14,
    borderRadius: 10,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 9%, ${tokens.surface})`,
  },
  toldName: { display: 'block', fontWeight: 500 },
  was: { color: tokens.surfaceMutedForeground },
})

/** a day and its hour stay on one line */
const unbroken = (words: string) => words.replaceAll(' ', '\u00a0')

export default function StageFollower({ context }: { context: StageFollowerContext }) {
  const { batchId, stageId, from, until, shown } = context
  const query = useApiQuery(publicationApi)
  const when = useWhen()
  const following = useQuery({
    ...query.assessmentPublication.listFollowing.queryOptions(followingRead(batchId)),
    staleTime: 60_000,
  })
  const mine = following.data?.items.filter((one) => one.stageId === stageId) ?? []
  if (mine.length === 0) return null
  const lasts = (begins: string | null, ends: string | null) =>
    begins === null
      ? m.following_undated()
      : ends === null
        ? m.following_from({ from: unbroken(when.moment(Date.parse(begins))) })
        : m.following_span({
            from: unbroken(when.moment(Date.parse(begins))),
            until: unbroken(when.until(Date.parse(ends))),
          })
  const linked = (id: string) => ({
    page: 'assessment-publication/manage' as const,
    params: { batchId },
    search: { publication: id },
  })
  switch (shown.kind) {
    case 'bar':
      return mine.map(({ id, name }) => (
        <PageLink
          key={id}
          {...linked(id)}
          title={name}
          aria-label={name}
          {...stylex.props(styles.bar)}
        >
          <span {...stylex.props(styles.barName)}>{name}</span>
        </PageLink>
      ))
    case 'card':
      return (
        <section aria-label={m.following_title()} data-testid="stage-publications">
          <h3 {...stylex.props(styles.heading)}>{m.following_title()}</h3>
          {mine.map(({ id, name, state }) => (
            <PageLink key={id} {...linked(id)} {...stylex.props(styles.card)}>
              <span {...stylex.props(styles.name)}>
                {name}
                <StateMark state={state} />
              </span>
              <span {...stylex.props(styles.line)}>{lasts(from, until)}</span>
              <span {...stylex.props(styles.line)}>{m.following_along()}</span>
            </PageLink>
          ))}
        </section>
      )
    case 'moved':
      return mine.map(({ id, name }) => (
        <div key={id} {...stylex.props(styles.told)}>
          <span {...stylex.props(styles.toldName)}>{m.following_moves({ name })}</span>
          <span {...stylex.props(styles.line, styles.was)}>{lasts(from, until)}</span>
          <span {...stylex.props(styles.line)}>{lasts(shown.from, shown.until)}</span>
        </div>
      ))
    case 'gone':
      return mine.map(({ id, name }) => (
        <div key={id} {...stylex.props(styles.told)}>
          <span {...stylex.props(styles.toldName)}>{m.following_loses({ name })}</span>
          <span {...stylex.props(styles.line)}>{m.following_losesSays()}</span>
        </div>
      ))
  }
}
