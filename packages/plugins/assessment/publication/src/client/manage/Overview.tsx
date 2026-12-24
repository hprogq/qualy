import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon } from 'lucide-react'
import { useQuery } from '@qualy/web-runtime/query'
import { useApiQuery, useDocumentNow } from '@qualy/web-runtime'
import { Card, CardHead } from '@qualy/ui/screen'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { publicationApi, type PublicationDetail } from '../api.ts'
import { othersWords, ranksWords, useClock, useMoment, useWindowWords } from '../words.ts'
import { Spread } from './Spread.tsx'

// What a publication is, at a glance: the moment it shows, when and to whom,
// how the results lie - and, before it is confirmed, what somebody would want
// to have thought of first. None of that stops them; only a wrong result does.

const phone = '@media (max-width: 767.98px)'

const styles = stylex.create({
  column: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 20 },
  notes: { display: 'flex', flexDirection: 'column' },
  note: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 4,
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    paddingInline: 16,
    paddingBlock: 11,
    fontSize: 13.5,
    lineHeight: 1.6,
  },
  noteIcon: { width: 15, height: 15, flexShrink: 0, color: tokens.mutedForeground },
  noteWarn: { color: tokens.warningForeground },
  noteOk: { color: tokens.successForeground },
  noteWords: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: '14rem' },
  noteBone: { height: 14, width: '40%', borderRadius: 4 },
  link: {
    borderWidth: 0,
    padding: 0,
    backgroundColor: 'transparent',
    font: 'inherit',
    fontWeight: 500,
    color: tokens.primary,
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: '0.2em',
    cursor: 'pointer',
  },
  // said whole at any width: a moment cut short is not a moment
  facts: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(13rem, 1.2fr) minmax(13rem, 1.4fr) minmax(0, 1fr) minmax(0, 1fr)',
      '@media (max-width: 1099.98px)': 'repeat(2, minmax(0, 1fr))',
      [phone]: 'minmax(0, 1fr)',
    },
    margin: 0,
    columnGap: 24,
    rowGap: 14,
    paddingInline: 16,
    paddingBlock: 14,
  },
  fact: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 4 },
  factSaid: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    margin: 0,
    fontSize: 14,
    lineHeight: 1.5,
    fontVariantNumeric: 'tabular-nums',
  },
  factAside: { fontSize: 12, color: tokens.mutedForeground },
  results: {
    display: 'grid',
    gap: { default: 40, [phone]: 24 },
    gridTemplateColumns: { default: 'minmax(0, 15rem) minmax(0, 1fr)', [phone]: 'minmax(0, 1fr)' },
    paddingInline: 16,
    paddingBlock: 18,
  },
  figures: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    alignContent: 'start',
    margin: 0,
    columnGap: 16,
    rowGap: 18,
  },
  figure: { display: 'flex', flexDirection: 'column', gap: 2 },
  figureName: { fontSize: 12, color: tokens.mutedForeground },
  figureSaid: {
    margin: 0,
    fontSize: 20,
    lineHeight: 1.3,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  spread: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 10 },
})

export function Overview({
  publication,
  onDifferences,
  onSettings,
}: {
  publication: PublicationDetail
  onDifferences: () => void
  onSettings: () => void
}) {
  const exact = useMoment()
  const clock = useClock(publication.asOf)
  const when = useWindowWords()
  const { figures, audience, round } = publication
  const draft = publication.state === 'draft'
  return (
    <div {...stylex.props(styles.column)}>
      {draft && (
        <Card data-testid="publication-notes-before">
          <CardHead title={m.before_title()} />
          <Before publication={publication} onDifferences={onDifferences} onSettings={onSettings} />
        </Card>
      )}
      <Card>
        <dl data-testid="publication-facts" {...stylex.props(styles.facts)}>
          {[
            [m.fact_asOf(), exact(publication.asOf), clock] as const,
            [m.fact_window(), when(publication)] as const,
            [m.fact_others(), othersWords(audience, round)] as const,
            [m.fact_ranks(), ranksWords(audience, round)] as const,
          ].map(([name, said, aside]) => (
            <div key={name} {...stylex.props(styles.fact)}>
              <dt {...stylex.props(styles.figureName)}>{name}</dt>
              <dd {...stylex.props(styles.factSaid)}>
                {said}
                {aside !== undefined && <span {...stylex.props(styles.factAside)}>{aside}</span>}
              </dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card>
        <CardHead title={m.figures_title()} note={m.figures_people({ people: figures.people })} />
        <div {...stylex.props(styles.results)}>
          <dl {...stylex.props(styles.figures)}>
            {(
              [
                [m.figures_highest(), figures.highest],
                [m.figures_lowest(), figures.lowest],
                [m.figures_mean(), figures.mean],
                [m.figures_median(), figures.median],
                [m.figures_counted(), figures.claims.counted],
                [m.figures_capped(), figures.capped],
              ] as const
            ).map(([name, said]) => (
              <div key={name} {...stylex.props(styles.figure)}>
                <dt {...stylex.props(styles.figureName)}>{name}</dt>
                <dd {...stylex.props(styles.figureSaid)}>{said}</dd>
              </div>
            ))}
          </dl>
          <div {...stylex.props(styles.spread)}>
            <span {...stylex.props(styles.figureName)}>{m.spread_title()}</span>
            <Spread figures={figures} />
          </div>
        </div>
      </Card>
    </div>
  )
}

function Note({ tone, children }: { tone: 'warn' | 'info' | 'ok'; children: ReactNode }) {
  const Icon = tone === 'warn' ? TriangleAlertIcon : tone === 'ok' ? CircleCheckIcon : InfoIcon
  return (
    <div data-testid="publication-note" data-tone={tone} {...stylex.props(styles.note)}>
      <Icon
        aria-hidden
        {...stylex.props(
          styles.noteIcon,
          tone === 'warn' && styles.noteWarn,
          tone === 'ok' && styles.noteOk,
        )}
      />
      {children}
    </div>
  )
}

/** what is worth a thought before it is confirmed; whether to wait is not this page's to say */
function Before({
  publication,
  onDifferences,
  onSettings,
}: {
  publication: PublicationDetail
  onDifferences: () => void
  onSettings: () => void
}) {
  const query = useApiQuery(publicationApi)
  const now = useDocumentNow()
  const { claims } = publication.figures
  // the round as it is now, worked out for the asking: whether it has moved on
  const moved = useQuery({
    ...query.assessmentPublication.listPublicationDifferences.queryOptions({
      params: { publicationId: publication.id },
      query: { page: '1', limit: '1' },
    }),
    staleTime: 120_000,
  })
  const { stage, timing } = publication
  /** whole days since the moment it is of */
  const old = Math.floor((now - Date.parse(publication.asOf)) / 86_400_000)
  const words = (said: string) => <span {...stylex.props(styles.noteWords)}>{said}</span>
  return (
    <div {...stylex.props(styles.notes)}>
      {timing.kind === 'stage' && stage === null && (
        <Note tone="warn">
          {words(m.window_stageGone())}
          <button type="button" onClick={onSettings} {...stylex.props(styles.link)}>
            {m.before_toSettings()}
          </button>
        </Note>
      )}
      {claims.undecided > 0 && (
        <Note tone="warn">{words(m.before_undecided({ count: claims.undecided }))}</Note>
      )}
      {claims.unsent > 0 && (
        <Note tone="info">{words(m.before_unsent({ count: claims.unsent }))}</Note>
      )}
      {moved.isPending ? (
        <div {...stylex.props(styles.note)}>
          <Skeleton className={stylex.props(styles.noteBone).className} />
        </div>
      ) : moved.data !== undefined && moved.data.total > 0 ? (
        <Note tone="warn">
          {words(m.before_moved({ count: moved.data.total }))}
          <button type="button" onClick={onDifferences} {...stylex.props(styles.link)}>
            {m.before_toDifferences()}
          </button>
        </Note>
      ) : moved.data !== undefined ? (
        <Note tone="ok">{words(m.before_still())}</Note>
      ) : null}
      {moved.data?.frame === false && <Note tone="warn">{words(m.before_rules())}</Note>}
      {old >= 1 && <Note tone="info">{words(m.before_old({ days: old }))}</Note>}
      {publication.appeals === false && <Note tone="info">{words(m.before_noAppeals())}</Note>}
      {publication.replaces !== null && (
        <Note tone="info">{words(m.before_replaces({ name: publication.replaces.name }))}</Note>
      )}
    </div>
  )
}
