import * as stylex from '@stylexjs/stylex'
import { CheckIcon } from 'lucide-react'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { FolioLine, FolioRise, FolioTabs } from '@qualy/ui/folio'
import { Tabs } from '@qualy/ui/tabs'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { auditApi } from './api.ts'
import { DaysField } from './DaysBand.tsx'
import { actsRead, SIGN_INS, signInsRead } from './reads.ts'
import type { TrailState } from './use-trail.ts'
import * as m from '#messages'

// The trail in the hand, where the parts of the product do not stand beside it:
// what was done and who came in are two tabs of one page, and a part of it is one of
// the things the list is narrowed by.

const styles = stylex.create({
  key: { height: 44, flexShrink: 0, fontSize: 15 },
  keyOn: { fontWeight: 600, boxShadow: `inset 0 0 0 1.5px ${tokens.foreground}` },
  part: { paddingBlockEnd: 22 },
  name: { marginBlockEnd: 4, fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  days: { marginBlockStart: 10 },
  kind: {
    display: 'flex',
    width: '100%',
    minHeight: 48,
    alignItems: 'center',
    gap: 10,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 15,
    lineHeight: '22px',
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  kindOn: { fontWeight: 600 },
  many: {
    marginInlineStart: 'auto',
    fontSize: 14,
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  tick: { width: 18, height: 18, flexShrink: 0 },
  noTick: { visibility: 'hidden' },
  done: { width: '100%', height: 46 },
})

/** what was done, and who came in */
export function TrailTabs({ trail: { place, turn } }: { trail: TrailState }) {
  const on = place.view === SIGN_INS ? SIGN_INS : 'acts'
  return (
    <AtWidth below={768}>
      <Tabs
        variant="line"
        value={on}
        onValueChange={(next) => turn(next === SIGN_INS ? SIGN_INS : '')}
      >
        <FolioLine>
          <FolioTabs
            label={m.events_title()}
            chosen={on}
            tabs={[
              { value: 'acts', name: m.acts_title() },
              { value: SIGN_INS, name: m.signIns_title() },
            ]}
          />
        </FolioLine>
      </Tabs>
    </AtWidth>
  )
}

const isNarrowed = ({ view, from }: TrailState['place']) =>
  from !== '' || (view !== '' && view !== SIGN_INS)

/** opens the sheet of what the list may be narrowed by, and says whether it is */
export function TrailFilterKey({ trail: { place, setFiltering } }: { trail: TrailState }) {
  return (
    <Button
      variant="outline"
      aria-haspopup="dialog"
      data-testid="trail-filter"
      onClick={() => setFiltering(true)}
      className={stylex.props(styles.key, isNarrowed(place) && styles.keyOn).className}
    >
      {m.filter_key()}
    </Button>
  )
}

/** the days and the part of the product, chosen in a sheet from below over the list they narrow */
export function TrailFilter({ trail }: { trail: TrailState }) {
  const { place, zone, summary, narrow, filtering, setFiltering } = trail
  const query = useApiQuery(auditApi)
  const signIns = place.view === SIGN_INS
  // the list under it has asked for the same
  const acts = useQuery({
    ...query.audit.listAuditActs.queryOptions(actsRead(place, zone)),
    placeholderData: (before) => before,
    enabled: filtering && !signIns,
  })
  const attempts = useQuery({
    ...query.audit.listSignIns.queryOptions(signInsRead(place, zone)),
    placeholderData: (before) => before,
    enabled: filtering && signIns,
  })
  const areas = summary.data?.areas ?? []
  const kinds = [
    { id: '', name: m.filter_every(), many: areas.reduce((sum, { many }) => sum + many, 0) },
    ...areas,
  ]
  return (
    <FolioRise
      open={filtering}
      short
      title={m.filter_key()}
      onClose={() => setFiltering(false)}
      foot={
        <Button onClick={() => setFiltering(false)} className={stylex.props(styles.done).className}>
          {signIns
            ? m.filter_seeSignIns({ count: attempts.data?.total ?? 0 })
            : m.filter_seeActs({ count: acts.data?.total ?? 0 })}
        </Button>
      }
    >
      <div {...stylex.props(styles.part)}>
        <div {...stylex.props(styles.name)}>{m.days_key()}</div>
        <div {...stylex.props(styles.days)}>
          <DaysField trail={trail} />
        </div>
      </div>
      {!signIns && areas.length > 0 && (
        <div role="radiogroup" aria-label={m.filter_kind()}>
          <div {...stylex.props(styles.name)}>{m.filter_kind()}</div>
          {kinds.map(({ id, name, many }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={place.view === id}
              onClick={() => narrow(id)}
              {...stylex.props(styles.kind, place.view === id && styles.kindOn)}
            >
              <CheckIcon
                aria-hidden
                {...stylex.props(styles.tick, place.view !== id && styles.noTick)}
              />
              {name}
              <span {...stylex.props(styles.many)}>{m.trail_many({ count: many })}</span>
            </button>
          ))}
        </div>
      )}
    </FolioRise>
  )
}
