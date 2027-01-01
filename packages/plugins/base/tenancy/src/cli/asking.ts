import os from 'node:os'
import { createInterface } from 'node:readline/promises'
import { parseArgs, type ParseArgsConfig } from 'node:util'
import { Effect } from 'effect'
import { MeterCatalog, type BoundMeter } from '@qualy/allowance-contract/plugin'
import { CliRefused } from '@qualy/plugin-kit/cli'
import type { Given, Run } from '../server/index.ts'
import { amountAsked, amountFrom, dateFrom } from '../words.ts'

// What was typed, read once for all of these commands.
//
// The limits an institution can be given are options of the plugins that hold
// it to them, so which ones there are is only known once the assembly stands:
// a command reads them from there, and its usage names them.

type Options = NonNullable<ParseArgsConfig['options']>
type Values<O extends Options> = {
  readonly [K in keyof O]?: O[K]['type'] extends 'boolean' ? boolean : string
}

export const usageError = (why: string, usage: string) =>
  Effect.fail(new CliRefused(`${why}\nusage: qualy tenant ${usage}`, 2))

/** the options a command knows and what stands beside them; anything else is a mistake, and said to be */
export const typed = <const O extends Options>(
  args: readonly string[],
  options: O,
  usage: string,
  named: 'one' | 'none',
) =>
  Effect.gen(function* () {
    const parsed = yield* Effect.try({
      try: () =>
        parseArgs({
          args: [...args],
          options,
          allowPositionals: true,
          strict: true,
        }) as unknown as {
          values: Values<O>
          positionals: string[]
        },
      // its first sentence says what is wrong; the rest is advice for other programs
      catch: (error) => (error as Error).message.split(/(?<=\.)\s/)[0]!.replace(/\.$/, ''),
    }).pipe(Effect.catch((why) => usageError(why, usage)))
    const [slug, ...more] = parsed.positionals
    if (more.length > 0 || (named === 'none' && slug !== undefined))
      return yield* usageError(`"${more[0] ?? slug}" says nothing here`, usage)
    if (named === 'one' && slug === undefined) return yield* usageError('which institution?', usage)
    return { slug: slug ?? '', values: parsed.values }
  })

/** the limits there are to be given here, by their options */
export const limitOptions = Effect.map(MeterCatalog, (meters) => {
  const given = meters.filter(
    (meter): meter is BoundMeter & { readonly option: string } => meter.option !== undefined,
  )
  return {
    meters: given,
    /** each with an amount */
    withAmounts: Object.fromEntries(
      given.map(({ option }) => [option, { type: 'string' as const }]),
    ),
    /** each by itself */
    alone: Object.fromEntries(given.map(({ option }) => [option, { type: 'boolean' as const }])),
    usage: given.map(({ option, unit }) => `[--${option} ${amountAsked(unit)}|default]`).join(' '),
  }
})

/** the amounts that were typed for them */
export const limitsFrom = (
  meters: readonly (BoundMeter & { readonly option: string })[],
  values: Readonly<Record<string, unknown>>,
  usage: string,
) =>
  Effect.forEach(
    meters.filter(({ option }) => values[option] !== undefined),
    (meter) => {
      const said = String(values[meter.option])
      const amount = amountFrom(meter.unit, said)
      const example = meter.unit === 'bytes' ? '200GB' : '50000'
      return amount === undefined
        ? usageError(
            `--${meter.option} ${said} is no amount; such as ${example}, or default`,
            usage,
          )
        : Effect.succeed<Given>({ meter, amount })
    },
  )

export const expiryFrom = (said: string | undefined, usage: string) => {
  if (said === undefined) return Effect.succeed(undefined)
  const at = dateFrom(said)
  return at === undefined
    ? usageError(
        `--expires ${said} is no date; such as 2027-12-31, 2027-12-31T18:00+08:00, or never`,
        usage,
      )
    : Effect.succeed(at)
}

/** whoever is at the machine: the wrapper a deployment runs this through says who that is outside the container */
const operator = Effect.sync(() => {
  const said = process.env['QUALY_OPERATOR']?.trim()
  if (said) return said.slice(0, 255)
  try {
    return os.userInfo().username
  } catch {
    // an image whose user has no entry of its own
    return 'unknown'
  }
})

export const runOf = (command: string): Effect.Effect<Run> =>
  Effect.map(operator, (by) => ({ command, operator: by }))

/** has somebody type a word again before something is taken away for good */
export const typedAgain = (question: string) =>
  Effect.tryPromise(async () => {
    const terminal = createInterface({ input: process.stdin, output: process.stdout })
    try {
      return (await terminal.question(question)).trim()
    } finally {
      terminal.close()
    }
  }).pipe(Effect.orElseSucceed(() => ''))

export const atTerminal = () => process.stdin.isTTY === true
