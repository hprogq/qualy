import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Stepper } from '@qualy/ui/stepper'
import { Switch } from '@qualy/ui/switch'
import type { ResponseTerms } from '../../review/terms.ts'
import { useWhen } from '@qualy/web-runtime/when'
import type { BatchDto } from '../phase/model.ts'
import { limitsOf, type TermName, termsToStartWith, withTerm } from './terms.ts'
import * as m from '#messages'

// How long somebody may be given to answer: whether the round sets deadlines
// at all, the three numbers that bound them, and what follows from both.

const styles = stylex.create({
  panel: { maxWidth: 520, fontSize: 14, lineHeight: '22px' },
  top: { display: 'flex', alignItems: 'center', gap: 16, fontWeight: 600 },
  // the switch keeps room around itself for a thumb; the edge is the track's
  switch: { display: 'flex', marginInlineStart: 'auto', marginInlineEnd: -7 },
  says: {
    margin: 0,
    marginBlockStart: 2,
    color: tokens.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  rows: { marginBlockStart: 14 },
  row: {
    display: 'flex',
    minHeight: { default: 52, [breakpoints.phone]: 60 },
    alignItems: 'center',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  stepper: { display: 'flex', marginInlineStart: 'auto' },
  follows: {
    display: 'grid',
    gridTemplateColumns: 'minmax(84px, max-content) minmax(0, 1fr)',
    columnGap: 12,
    rowGap: 8,
    margin: 0,
    paddingBlockStart: 14,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  what: { color: tokens.mutedForeground },
  follow: { margin: 0, textWrap: 'var(--q-tidy-wrap)' },
  // ---- what a reviewer is offered ----
  title: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  many: { margin: 0, marginBlockStart: 8, textWrap: 'var(--q-tidy-wrap)' },
  spans: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 6,
    margin: 0,
    marginBlockStart: 10,
    padding: 0,
    listStyleType: 'none',
  },
  span: {
    display: 'flex',
    height: 28,
    alignItems: 'center',
    gap: 6,
    paddingInline: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    fontSize: 13,
    whiteSpace: 'nowrap',
  },
  usual: {
    borderColor: 'transparent',
    boxShadow: `inset 0 0 0 1.5px ${tokens.foreground}`,
    fontWeight: 600,
  },
  usualWord: { fontWeight: 400, color: tokens.mutedForeground },
})

const ROWS: readonly { readonly name: TermName; readonly title: () => string }[] = [
  { name: 'min', title: m.settings_termsMin },
  { name: 'max', title: m.settings_termsMax },
  { name: 'preset', title: m.settings_termsPreset },
]

export function TermsPanel({
  batch,
  saved,
  shown,
  editable,
  onChange,
}: {
  batch: BatchDto
  /** what the round has, which turning deadlines on again goes back to */
  saved: ResponseTerms | null
  shown: ResponseTerms | null
  editable: boolean
  onChange: (next: ResponseTerms | null) => void
}) {
  const { moment } = useWhen()
  // when reviewing ends is the plan's to say, whatever stands on this page
  const until = batch.response?.until ?? null
  return (
    <div {...stylex.props(styles.panel)}>
      <div {...stylex.props(styles.top)}>
        {m.settings_termsOn()}
        <span {...stylex.props(styles.switch)}>
          <Switch
            checked={shown !== null}
            disabled={!editable}
            aria-label={m.settings_termsOn()}
            onCheckedChange={(on) => onChange(on ? termsToStartWith(saved) : null)}
          />
        </span>
      </div>
      <p {...stylex.props(styles.says)}>
        {(shown === null ? m.settings_termsSaysOff : m.settings_termsSays)()}
      </p>
      {shown !== null && (
        <>
          <div {...stylex.props(styles.rows)}>
            {ROWS.map(({ name, title }) => (
              <div key={name} data-term={name} {...stylex.props(styles.row)}>
                {title()}
                <span {...stylex.props(styles.stepper)}>
                  <Stepper
                    value={shown[name]}
                    {...limitsOf(shown, name)}
                    disabled={!editable}
                    label={title()}
                    unit={m.deadline_unit()}
                    lessLabel={m.settings_termsLess({ name: title() })}
                    moreLabel={m.settings_termsMore({ name: title() })}
                    onChange={(days) => onChange(withTerm(shown, name, days))}
                  />
                </span>
              </div>
            ))}
          </div>
          <dl {...stylex.props(styles.follows)}>
            <dt {...stylex.props(styles.what)}>{m.settings_termsLatest()}</dt>
            <dd {...stylex.props(styles.follow)}>
              {until === null
                ? m.settings_termsLatestSays()
                : m.settings_termsLatestAt({ at: moment(Date.parse(until)) })}
            </dd>
            <dt {...stylex.props(styles.what)}>{m.settings_termsOverdue()}</dt>
            <dd {...stylex.props(styles.follow)}>{m.settings_termsOverdueSays()}</dd>
          </dl>
        </>
      )}
    </div>
  )
}

/** more of them are said as a span rather than listed */
const LISTED = 7

/** the times a reviewer is offered under these terms, while reviewing goes on long enough */
export function OfferedTimes({ terms }: { terms: ResponseTerms }) {
  const days = Array.from({ length: terms.max - terms.min + 1 }, (_, step) => terms.min + step)
  return (
    <section aria-label={m.settings_termsOffered()}>
      <h3 {...stylex.props(styles.title)}>{m.settings_termsOffered()}</h3>
      {days.length > LISTED ? (
        <p {...stylex.props(styles.many)}>{m.settings_termsMany(terms)}</p>
      ) : (
        <ul {...stylex.props(styles.spans)}>
          {days.map((count) => (
            <li
              key={count}
              data-offered={count}
              {...stylex.props(styles.span, count === terms.preset && styles.usual)}
            >
              {m.deadline_days({ count })}
              {count === terms.preset && (
                <span {...stylex.props(styles.usualWord)}>{m.settings_termsUsual()}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
