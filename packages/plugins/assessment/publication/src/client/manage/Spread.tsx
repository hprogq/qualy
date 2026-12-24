import * as stylex from '@stylexjs/stylex'
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { PublicationDetail } from '../api.ts'

// How many people came to about how much: a bar for each even step from the
// lowest total to the highest. Read for its shape - somebody far off the rest
// is what whoever checks it over is looking for - so only the two ends are
// written out, and each bar says its own step when it is pointed at or read.

const styles = stylex.create({
  chart: { display: 'flex', flexDirection: 'column', gap: 6, margin: 0 },
  // the plot stands on its own line; there is nothing above it to read off
  plot: {
    display: 'flex',
    height: 120,
    alignItems: 'flex-end',
    gap: 2,
    margin: 0,
    padding: 0,
    listStyleType: 'none',
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
  },
  // the whole column answers the pointer, however short its bar
  step: {
    display: 'flex',
    height: '100%',
    minWidth: 0,
    flexGrow: 1,
    flexBasis: 0,
    flexDirection: 'column',
    justifyContent: 'flex-end',
    alignItems: 'center',
    borderRadius: 4,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
  },
  bar: {
    width: '100%',
    borderStartStartRadius: 4,
    borderStartEndRadius: 4,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 48%, ${tokens.surface})`,
  },
  // the scale, said once: how many the tallest one is
  tallest: {
    paddingBottom: 3,
    fontSize: 12,
    lineHeight: 1.2,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  ends: {
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
})

/** the room the tallest bar leaves for its own count */
const HEAD = 20

export function Spread({
  figures: { spread, lowest, highest },
}: {
  figures: PublicationDetail['figures']
}) {
  const most = Math.max(1, ...spread.map(({ people }) => people))
  const tallest = spread.findIndex(({ people }) => people === most)
  return (
    <figure aria-label={m.spread_title()} {...stylex.props(styles.chart)}>
      <ol {...stylex.props(styles.plot)}>
        {spread.map((step, at) => {
          const said = m.spread_step({ from: step.from, to: step.to, people: step.people })
          return (
            <Tooltip key={step.from}>
              <TooltipTrigger asChild>
                <li aria-label={said} tabIndex={0} {...stylex.props(styles.step)}>
                  {at === tallest && (
                    <span aria-hidden {...stylex.props(styles.tallest)}>
                      {step.people}
                    </span>
                  )}
                  <span
                    aria-hidden
                    {...stylex.props(styles.bar)}
                    // one person is still to be seen beside three hundred
                    style={{
                      height:
                        step.people === 0
                          ? 0
                          : `max(3px, calc((100% - ${String(HEAD)}px) * ${String(step.people / most)}))`,
                    }}
                  />
                </li>
              </TooltipTrigger>
              <TooltipContent>{said}</TooltipContent>
            </Tooltip>
          )
        })}
      </ol>
      <div aria-hidden {...stylex.props(styles.ends)}>
        <span>{lowest}</span>
        <span>{highest}</span>
      </div>
    </figure>
  )
}
