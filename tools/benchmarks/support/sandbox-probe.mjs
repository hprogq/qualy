// Asks the sandbox of a release, from inside a container of the same release:
// ../sandbox.ts puts it there. Plain JavaScript, since it runs among the
// image's packages and not among this repository's.
import fs from 'node:fs'
import { Sandbox, sandboxLayer } from '@qualy/plugin-sandbox/service'
import { Effect } from 'effect'
import { programValues, readFormulaAnswer } from './src/language/index.ts'

const PLUGIN = '@qualy/plugin-assessment-formula-moonbit'
const formulas = JSON.parse(fs.readFileSync('/given/formulas.json', 'utf8'))
const step = process.argv[2]

const spread = (times) => {
  const sorted = [...times].sort((a, b) => a - b)
  const at = (share) =>
    `${sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))].toFixed(2)} ms`
  return `${times.length} times: first ${times[0].toFixed(2)} ms, usually ${at(0.5)}, 95% within ${at(0.95)}, at most ${at(1)}`
}
const timed = (work) =>
  Effect.gen(function* () {
    const from = performance.now()
    const answer = yield* work
    return [performance.now() - from, answer]
  })

const work = Effect.gen(function* () {
  const sandbox = yield* Sandbox
  const compile = ({ source, parameters }) =>
    sandbox
      .use(PLUGIN, { source, parameters })
      .pipe(Effect.map(({ program }) => Buffer.from(program, 'base64')))

  const compiling = (times) =>
    Effect.gen(function* () {
      const took = []
      for (let i = 0; i < times; i += 1) {
        took.push((yield* timed(compile(formulas[i % formulas.length])))[0])
      }
      return took
    })
  const running = (rounds, together) =>
    Effect.gen(function* () {
      const programs = yield* Effect.forEach(formulas, compile)
      const took = []
      for (let i = 0; i < rounds; i += 1) {
        const at = i % formulas.length
        const { parameters, examples } = formulas[at]
        const asked = Array.from({ length: together }, (_, n) => examples[n % examples.length])
        const calls = asked.map(({ input }) => programValues(parameters, input))
        const [ms, outcomes] = yield* timed(sandbox.run(programs[at], calls))
        outcomes.forEach((outcome, n) => {
          const { amount } = readFormulaAnswer(outcome)
          if (amount !== asked[n].expected) throw new Error(`${amount} is not ${asked[n].expected}`)
        })
        took.push(ms)
      }
      return took
    })
  /** somebody typing on, asking what could follow after every letter */
  const writing = (person) =>
    Effect.gen(function* () {
      const { source, parameters } = formulas[(person * 3) % formulas.length]
      const took = []
      for (let i = 0; i < 40; i += 1) {
        const typed = 'round'.slice(0, i % 5)
        const text = `${source}\nfn half(value : Decimal) -> Decimal {\n  value.${typed}\n}\n`
        const line = text.split('\n').length - 2
        const question = { ask: 'complete', at: { line, column: 9 + typed.length } }
        const conversation = `person ${person}`
        const [ms] = yield* timed(
          sandbox.ask({ plugin: PLUGIN, conversation, about: { parameters }, text, question }),
        )
        took.push(ms)
        yield* Effect.sleep(120)
      }
      return took
    })
  const everybodyWriting = Effect.map(
    Effect.forEach([0, 1, 2, 3, 4, 5], writing, { concurrency: 'unbounded' }),
    (people) => people.flat(),
  )

  switch (step) {
    case 'compile':
      return [spread(yield* compiling(30))]
    case 'run':
      return [spread(yield* running(2_000, 1))]
    case 'page':
      return [spread(yield* running(200, 100))]
    case 'write':
      return [spread(yield* everybodyWriting)]
    case 'everything': {
      const [helped, compiled, ran] = yield* Effect.all(
        [everybodyWriting, compiling(12), running(500, 1)],
        { concurrency: 'unbounded' },
      )
      return [
        `help, ${spread(helped)}`,
        `compiling, ${spread(compiled)}`,
        `running, ${spread(ran)}`,
      ]
    }
  }
})

const lines = await Effect.runPromise(
  work.pipe(Effect.provide(sandboxLayer('/run/qualy-sandbox/sandbox.sock')), Effect.scoped),
)
console.log(lines.join('\n'))
process.exit(0)
