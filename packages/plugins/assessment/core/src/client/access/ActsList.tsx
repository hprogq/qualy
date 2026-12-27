import * as stylex from '@stylexjs/stylex'
import { HistoryIcon } from 'lucide-react'
import { useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { waveAt, Words } from '@qualy/ui/outline'
import { NothingHere } from '../review/desk/NothingHere.tsx'
import { useActSaid } from './act-words.ts'
import { KindKeys } from './KindKeys.tsx'
import { isPlain, type StaffGo } from './use-staff-go.ts'
import type { Staff } from './use-staff.ts'
import { GROUP_WORD } from './words.ts'
import * as m from '#messages'

// Everything that was done to anybody's authority in the round, a line to
// each act: by whoever runs it, and by the organization.

const styles = stylex.create({
  list: {
    paddingBlockEnd: 28,
    paddingInline: { default: 18, [breakpoints.phone]: `calc(${layout.pageGutter} - 10px)` },
  },
  one: {
    display: 'grid',
    boxSizing: 'border-box',
    width: '100%',
    gridTemplateColumns: {
      default: '152px minmax(0, 1fr) auto',
      [breakpoints.phone]: 'minmax(0, 1fr) auto',
    },
    columnGap: 12,
    alignItems: 'start',
    paddingBlock: 14,
    paddingInline: 10,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    textAlign: 'start',
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceInset },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  at: {
    gridRow: { default: 'auto', [breakpoints.phone]: 1 },
    gridColumn: { default: 'auto', [breakpoints.phone]: 2 },
    fontSize: { default: 14, [breakpoints.phone]: 13 },
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  words: {
    minWidth: 0,
    gridColumn: { default: 'auto', [breakpoints.phone]: '1' },
    gridRow: { default: 'auto', [breakpoints.phone]: '1 / span 2' },
  },
  head: {
    display: { default: 'flex', [breakpoints.phone]: 'block' },
    gap: 10,
  },
  name: { flexShrink: 0, fontWeight: 600 },
  many: { flexShrink: 0, color: tokens.surfaceMutedForeground },
  main: {
    display: { default: 'inline', [breakpoints.phone]: 'block' },
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: { default: 'nowrap', [breakpoints.phone]: 'normal' },
  },
  under: { display: 'flex', gap: 16, color: tokens.mutedForeground },
  who: {
    flexShrink: 0,
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  note: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  by: {
    gridColumn: { default: 'auto', [breakpoints.phone]: 2 },
    alignSelf: { default: 'start', [breakpoints.phone]: 'end' },
    justifySelf: 'end',
    color: tokens.mutedForeground,
  },
  more: { display: 'flex', justifyContent: 'center', paddingBlock: 18 },
  still: { cursor: 'default', backgroundColor: 'transparent' },
  waits: { maskImage: 'linear-gradient(to bottom, #000 45%, transparent 98%)' },
})

export function ActsList({
  work,
  go,
  onOpen,
}: {
  work: Staff
  go: StaffGo
  onOpen: (actId: string) => void
}) {
  const { acts, place } = work
  const failures = useLoadFailure()
  const said = useActSaid()
  const pages = acts.data?.pages
  const groups = pages?.[0]?.groups
  const all = pages?.flatMap(({ items }) => items)
  const plain = isPlain(place)
  return (
    <>
      {groups !== undefined && (
        <KindKeys
          ruled
          label={m.access_byKind()}
          kinds={(['organization', 'temporary', 'turned'] as const).map((key) => ({
            key,
            name: GROUP_WORD[key](),
            many: groups[key],
          }))}
          chosen={place.group}
          onChoose={(kind) => go.narrow({ kind: kind ?? '' })}
        />
      )}
      <AsyncSection
        pending={acts.isPending && !acts.isError}
        error={acts.isError && pages === undefined ? failures.of(acts.error) : null}
        retrying={acts.isFetching}
        headingLevel={2}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void acts.refetch()}
        skeleton={<ActsWait />}
      >
        {all === undefined ? null : all.length === 0 ? (
          <NothingHere
            state={plain ? 'none' : 'narrowed'}
            title={plain ? m.access_noActs() : m.access_noActMatch()}
            says={plain ? m.access_noActsSays() : m.queue_noMatchSays()}
            icon={HistoryIcon}
            onClear={go.clear}
          />
        ) : (
          <div data-testid="acts-list" {...stylex.props(styles.list)}>
            {all.map((act) => {
              const { name, many, main, who, by, at } = said(act)
              return (
                <button
                  key={act.id}
                  type="button"
                  data-act={act.kind}
                  onClick={() => onOpen(act.id)}
                  {...stylex.props(styles.one)}
                >
                  <span {...stylex.props(styles.at)}>{at}</span>
                  <span {...stylex.props(styles.words)}>
                    <span {...stylex.props(styles.head)}>
                      <span {...stylex.props(styles.name)}>{name}</span>{' '}
                      {many !== null && <span {...stylex.props(styles.many)}>{many}</span>}{' '}
                      <span {...stylex.props(styles.main)}>{main}</span>
                    </span>
                    <span {...stylex.props(styles.under)}>
                      <span {...stylex.props(styles.who)}>{who}</span>
                      {act.note !== null && <span {...stylex.props(styles.note)}>{act.note}</span>}
                    </span>
                  </span>
                  <span {...stylex.props(styles.by)}>{by}</span>
                </button>
              )
            })}
            {acts.hasNextPage && (
              <div {...stylex.props(styles.more)}>
                <Button
                  variant="outline"
                  disabled={acts.isFetchingNextPage}
                  onClick={() => void acts.fetchNextPage()}
                >
                  {m.access_moreActs()}
                </Button>
              </div>
            )}
          </div>
        )}
      </AsyncSection>
    </>
  )
}

/** the same before they are here */
function ActsWait() {
  return (
    <div aria-hidden {...stylex.props(styles.list, styles.waits)}>
      {[148, 196, 124, 172, 156, 188].map((width, at) => (
        <div key={at} {...stylex.props(styles.one, styles.still, waveAt(at))}>
          <span {...stylex.props(styles.at)}>
            <Words w={116} />
          </span>
          <span {...stylex.props(styles.words)}>
            <Words w={width} />
            <Words w={width * 1.4} h={9} xstyle={styles.under} />
          </span>
          <span {...stylex.props(styles.by)}>
            <Words w={40} end />
          </span>
        </div>
      ))}
    </div>
  )
}
