import * as stylex from '@stylexjs/stylex'
import { CheckIcon, MinusIcon, XIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { ToldNote } from '@qualy/ui/folio'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import type { ApiResult } from '@qualy/web-runtime/api'
import type { authApi } from '../../api.ts'
import { signInReasonWords } from './refusal-words.ts'
import * as m from '#messages'

// How far a trial of a door got, step by step, what that means for the people
// it is for, and what the other side said - which is what its settings are
// checked against.

type Found = ApiResult<typeof authApi, 'identity', 'getAuthProviderTrial'>
type Stage = Found['at']

const styles = stylex.create({
  steps: { margin: 0, padding: 0, listStyle: 'none' },
  step: {
    display: 'grid',
    gridTemplateColumns: '20px minmax(0, 1fr) auto',
    alignItems: 'center',
    columnGap: 12,
    minHeight: 42,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
  },
  seal: {
    display: 'grid',
    width: 20,
    height: 20,
    placeItems: 'center',
    borderRadius: 10,
    color: tokens.primaryForeground,
    backgroundColor: tokens.success,
  },
  sealBad: { backgroundColor: tokens.danger },
  sealIdle: { color: tokens.mutedForeground, backgroundColor: tokens.surfaceMuted },
  mark: { width: 12, height: 12, strokeWidth: 3 },
  name: { fontWeight: 500 },
  idle: { color: tokens.mutedForeground },
  note: { fontVariantNumeric: 'tabular-nums', color: tokens.surfaceMutedForeground },
  facts: {
    display: 'grid',
    gridTemplateColumns: 'max-content minmax(0, 1fr)',
    columnGap: 16,
    rowGap: 8,
    margin: 0,
    fontSize: 14,
    lineHeight: '22px',
  },
  label: { color: tokens.mutedForeground },
  value: { margin: 0, overflowWrap: 'anywhere' },
  heading: {
    margin: 0,
    marginBlockEnd: 8,
    fontSize: 14,
    lineHeight: '22px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  told: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'fit-content(180px) minmax(0, 1fr)',
      [breakpoints.phone]: 'fit-content(130px) minmax(0, 1fr)',
    },
    columnGap: 20,
    rowGap: 6,
    margin: 0,
    paddingBlock: 12,
    paddingInline: 14,
    borderRadius: 10,
    backgroundColor: tokens.surfaceInset,
    fontSize: 13,
    lineHeight: '20px',
  },
  pair: { display: 'contents' },
  term: { overflowWrap: 'anywhere', color: tokens.surfaceMutedForeground },
})

const STAGES: readonly Stage[] = ['departure', 'return', 'proof', 'person']
const NAMES: Readonly<Record<Stage, () => string>> = {
  departure: m.trial_departure,
  return: m.trial_return,
  proof: m.trial_proof,
  person: m.trial_person,
}

/** what it comes to, for whoever administers the door */
const verdict = (found: Found, serving: boolean, term: string): string => {
  const { at, reason, by } = found
  switch (reason) {
    case null:
      return serving ? m.trial_passes() : m.trial_passesOnce()
    case 'binding-not-found':
      return serving ? m.trial_bindable() : m.trial_bindableOnce()
    case 'user-not-found':
      return by === null
        ? m.trial_unnamed()
        : found.finds === 'email'
          ? m.trial_noEmail({ by })
          : m.trial_noNumber({ term, by })
    case 'audience-excluded':
      return m.trial_audience()
    case 'user-disabled':
      return m.trial_disabled()
    case 'user-type-disabled':
      return m.trial_typeDisabled()
    case 'external-rejected':
      return at === 'return' ? m.trial_declined() : m.trial_rejected()
    case 'external-unavailable':
      return m.trial_unavailable()
    case 'external-invalid':
      return m.trial_invalid()
    case 'provider-unavailable':
      return m.trial_unfinished()
    default:
      return signInReasonWords(reason)
  }
}

export function TrialFindings({ found, serving }: { found: Found; serving: boolean }) {
  const term = useTerm(authTerms.businessNumber)
  // nobody has bound the account yet, which is where every such door begins
  const unbound = found.reason === 'binding-not-found'
  const ended = STAGES.indexOf(found.at)
  const stood = (index: number) =>
    index < ended
      ? 'done'
      : index > ended
        ? 'unreached'
        : found.reason === null
          ? 'done'
          : unbound
            ? 'open'
            : 'failed'
  const noteOf = (stage: Stage, state: ReturnType<typeof stood>) => {
    if (state === 'unreached') return m.trial_unreached()
    if (stage === 'person' && found.person !== null) {
      const { displayName, businessNo } = found.person
      return (
        <>
          {displayName}
          {businessNo !== null && ` ${businessNo}`}
        </>
      )
    }
    if (state === 'open') return m.trial_unbound()
    if (state === 'failed') return m.trial_failed()
    return stage === 'proof' && found.tookMs !== null ? m.trial_ms({ ms: found.tookMs }) : null
  }
  const basis =
    found.by === null
      ? undefined
      : `${
          found.finds === 'businessNo'
            ? term
            : found.finds === 'email'
              ? m.users_email()
              : m.trial_account()
        } ${found.by}`
  return (
    <>
      <ol data-testid="trial-steps" {...stylex.props(styles.steps)}>
        {STAGES.map((stage, index) => {
          const state = stood(index)
          const Mark = state === 'done' ? CheckIcon : state === 'failed' ? XIcon : MinusIcon
          return (
            <li key={stage} data-step={stage} data-state={state} {...stylex.props(styles.step)}>
              <span
                aria-hidden
                {...stylex.props(
                  styles.seal,
                  state === 'failed' && styles.sealBad,
                  (state === 'unreached' || state === 'open') && styles.sealIdle,
                )}
              >
                <Mark {...stylex.props(styles.mark)} />
              </span>
              <span {...stylex.props(styles.name, state === 'unreached' && styles.idle)}>
                {NAMES[stage]()}
              </span>
              <span {...stylex.props(styles.note, state === 'unreached' && styles.idle)}>
                {noteOf(stage, state) ??
                  (state === 'done' && <VisuallyHidden>{m.trial_done()}</VisuallyHidden>)}
              </span>
            </li>
          )
        })}
      </ol>
      <ToldNote due={found.reason !== null && !unbound} data-testid="trial-verdict">
        {verdict(found, serving, term)}
      </ToldNote>
      {(basis !== undefined || found.detail !== null) && (
        <dl data-testid="trial-facts" {...stylex.props(styles.facts)}>
          {found.detail !== null && (
            <>
              <dt {...stylex.props(styles.label)}>{m.trial_code()}</dt>
              <dd {...stylex.props(styles.value)}>{found.detail}</dd>
            </>
          )}
          {basis !== undefined && (
            <>
              <dt {...stylex.props(styles.label)}>{m.trial_by()}</dt>
              <dd {...stylex.props(styles.value)}>{basis}</dd>
            </>
          )}
        </dl>
      )}
      {found.told.length > 0 && (
        <section data-testid="trial-told">
          <h3 {...stylex.props(styles.heading)}>{m.trial_told()}</h3>
          <dl {...stylex.props(styles.told)}>
            {found.told.map(({ name, value }, index) => (
              // a server may use one name twice
              <div key={`${name}:${String(index)}`} {...stylex.props(styles.pair)}>
                <dt {...stylex.props(styles.term)}>{name}</dt>
                <dd {...stylex.props(styles.value)}>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </>
  )
}
