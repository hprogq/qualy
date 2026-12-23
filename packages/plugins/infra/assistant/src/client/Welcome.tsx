import * as stylex from '@stylexjs/stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { OpenAbility } from '../view.ts'
import { shared } from './shared.styles.ts'

const waving = stylex.keyframes({
  '0%, 60%, 100%': { transform: 'rotate(0deg)' },
  '10%, 30%': { transform: 'rotate(14deg)' },
  '20%': { transform: 'rotate(-8deg)' },
  '40%': { transform: 'rotate(-4deg)' },
  '50%': { transform: 'rotate(10deg)' },
})
const s = stylex.create({
  hello: {
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    gap: 8,
    height: '100%',
    minHeight: 170,
    paddingInline: 4,
  },
  helloLine: { gap: 10, margin: 0, fontSize: 22, fontWeight: 600, lineHeight: 1.3 },
  // a wave on arrival, once; still for a reader who asked for less motion
  wave: {
    display: 'inline-block',
    transformOrigin: '70% 80%',
    animationName: { default: waving, '@media (prefers-reduced-motion: reduce)': 'none' },
    animationDuration: '1.4s',
    animationTimingFunction: 'ease-in-out',
  },
  helloWords: { margin: 0, color: t.surfaceMutedForeground },
  offers: { margin: 0, paddingInlineStart: 20, color: t.surfaceMutedForeground },
  starters: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 },
  startersApart: { marginTop: 12 },
  starter: {
    maxWidth: '100%',
    paddingBlock: 7,
    paddingInline: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.border,
    backgroundColor: { default: t.surface, ':hover': t.hoverSurface },
    color: t.foreground,
    font: 'inherit',
    fontSize: 13,
    lineHeight: 1.5,
    textAlign: 'start',
    cursor: 'pointer',
  },
})

const STARTERS = 4
/** what to begin with: the first of every ability before the second of any */
const startersOf = (abilities: readonly OpenAbility[]) => {
  const most = Math.max(0, ...abilities.map(({ starters }) => starters.length))
  return Array.from({ length: most }, (_, i) =>
    abilities.flatMap(({ code, starters }) =>
      starters[i] === undefined ? [] : [{ ability: code, words: starters[i] }],
    ),
  )
    .flat()
    .slice(0, STARTERS)
}

// What a new conversation opens on: who this is, what they can do for this
// reader here, and something to begin with.
export function Welcome({
  displayName,
  abilities,
  onStart,
}: {
  displayName: string | undefined
  abilities: readonly OpenAbility[]
  onStart: (starter: { readonly ability: string; readonly words: string }) => void
}) {
  const starters = startersOf(abilities)
  const [only] = abilities
  return (
    <div {...stylex.props(s.hello)}>
      <h2 {...stylex.props(shared.row, s.helloLine)}>
        <span aria-hidden {...stylex.props(s.wave)}>
          👋
        </span>
        {displayName ? m.blankNamed({ name: displayName }) : m.blank()}
      </h2>
      {abilities.length > 1 ? (
        <>
          <p {...stylex.props(s.helloWords)}>{m.introMany()}</p>
          <ul {...stylex.props(s.offers)}>
            {abilities.map(({ code, offers }) => (
              <li key={code}>{offers}</li>
            ))}
          </ul>
        </>
      ) : (
        only && <p {...stylex.props(s.helloWords)}>{m.introOne({ offers: only.offers })}</p>
      )}
      {starters.length > 0 && (
        <div {...stylex.props(s.starters, s.startersApart)}>
          {starters.map((starter) => (
            <button
              key={starter.words}
              type="button"
              data-testid="assistant-starter"
              {...stylex.props(s.starter)}
              onClick={() => onStart(starter)}
            >
              {starter.words}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
