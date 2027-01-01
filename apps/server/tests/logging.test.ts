import { describe, expect, it } from 'vitest'
import { Effect } from 'effect'
import { RequestContext } from '@qualy/api-kit/request'
import { loggingLayer, resolveLogging } from '../src/logging.ts'

// The merge order is the contract: manifest defaults, environment overrides,
// mode defaults underneath - and misspellings are refused by name, because a
// level that silently fell back to Info would look applied while it is not.

describe('logging settings', () => {
  it('defaults by mode and lets the manifest raise them', () => {
    const dev = resolveLogging(undefined, {}, 'development')
    expect(dev).toMatchObject({ level: 'Info', format: 'pretty' })
    expect(dev.access).toMatchObject({ mode: 'api', level: 'Debug' })
    expect(dev.access.exclude).toEqual(['/health/live', '/health/ready'])

    const production = resolveLogging(undefined, {}, 'production')
    expect(production).toMatchObject({ level: 'Info', format: 'json' })
    expect(production.access.level).toBe('Info')

    const declared = resolveLogging(
      { level: 'warn', access: { mode: 'all' }, sources: { 'web:vite': 'error' } },
      {},
      'development',
    )
    expect(declared.level).toBe('Warn')
    expect(declared.access.mode).toBe('all')
    expect(declared.sources).toEqual({ 'web:vite': 'Error' })
  })

  it('lets the environment override the manifest, aliases included', () => {
    const settings = resolveLogging({ level: 'warn' }, { QUALY_LOG_LEVEL: 'verbose' }, 'production')
    expect(settings.level).toBe('Debug')
    // the unprefixed spelling works, the prefixed one wins
    expect(
      resolveLogging(undefined, { LOG_LEVEL: 'silent', QUALY_LOG_LEVEL: 'notice' }, 'development')
        .level,
    ).toBe('Info')
    expect(resolveLogging(undefined, { QUALY_ACCESS_LOG: 'off' }, 'development').access.mode).toBe(
      'off',
    )
  })

  // A per-source minimum is a FLOOR. The first implementation compared the two
  // levels the other way round, which kept the chatter and dropped exactly the
  // records an operator turns a source down to keep - errors - with no second
  // logger to catch them, because Logger.layer replaces the default set.
  it('applies a per-source minimum as a floor, sentinels included', () => {
    const written: string[] = []
    const settings = resolveLogging(
      { sources: { '@qualy/plugin-database': 'warn', quiet: 'off', loud: 'trace' } },
      {},
      'development',
    )
    const capture = { log: console.log }
    console.log = (line: string) => written.push(line)
    try {
      Effect.runSync(
        Effect.provide(
          Effect.gen(function* () {
            const say = (source: string) =>
              Effect.annotateLogs(
                Effect.all([
                  Effect.logDebug(`${source}-debug`),
                  Effect.logError(`${source}-error`),
                ]),
                { source },
              )
            yield* say('@qualy/plugin-database')
            yield* say('quiet')
            yield* say('loud')
            yield* say('unlisted')
          }),
          loggingLayer({ ...settings, level: 'Trace' }),
        ),
      )
    } finally {
      console.log = capture.log
    }
    const said = written.join('\n')
    // 'warn' keeps what is at or above it and drops what is below
    expect(said).toContain('@qualy/plugin-database-error')
    expect(said).not.toContain('@qualy/plugin-database-debug')
    // 'off' silences a source completely; 'trace' and an unlisted source keep everything
    expect(said).not.toContain('quiet-')
    expect(said).toContain('loud-debug')
    expect(said).toContain('loud-error')
    expect(said).toContain('unlisted-debug')
  })

  // The correlation contract for CLS: every json line names the request it
  // served and the span it was INSIDE when it spoke - a line said in a
  // business child span carries that span's id, not forever the HTTP
  // root's - as top-level keys a log index reaches without parsing nested
  // objects. Outside a request or a trace the keys are absent, never faked.
  it('stamps every json line with the request and the span that spoke', async () => {
    const written: string[] = []
    const capture = { log: console.log }
    console.log = (line: string) => written.push(line)
    let spoke: { traceId: string; spanId: string; name: string }
    try {
      spoke = await Effect.runPromise(
        Effect.provide(
          Effect.gen(function* () {
            yield* Effect.log('outside any request')
            yield* Effect.logError('from a render callback').pipe(
              Effect.annotateLogs({
                source: 'web:rsc',
                request_id: 'req-from-render',
                trace_id: '4e2c82313a694f97bf17f7d24cf1b621',
              }),
            )
            yield* Effect.log('of work in the background').pipe(
              Effect.annotateLogs({ tenant: 'arts' }),
            )
            return yield* Effect.gen(function* () {
              const child = yield* Effect.currentSpan
              yield* Effect.log('inside the request')
              return child
            }).pipe(
              Effect.withSpan('business-operation'),
              Effect.withSpan('http-root'),
              Effect.provideService(RequestContext, {
                requestId: 'req-under-test',
                clientIp: undefined,
                userAgent: undefined,
                traceId: undefined,
                sessionId: undefined,
                publicHost: undefined,
                addressed: { kind: 'institution', slug: 'law' },
                publicOrigin: undefined,
                bindSession: () => Effect.void,
                endpoint: undefined,
                bindEndpoint: () => Effect.void,
              }),
            )
          }),
          loggingLayer(resolveLogging({ format: 'json' }, {}, 'production')),
        ),
      )
    } finally {
      console.log = capture.log
    }
    const lines = written.map((line) => JSON.parse(line) as Record<string, unknown>)
    const outside = lines.find((line) => line.message === 'outside any request')!
    expect([outside.request_id, outside.tenant]).toEqual([undefined, undefined])
    const callback = lines.find((line) => line.message === 'from a render callback')
    expect(callback).toMatchObject({
      source: 'web:rsc',
      request_id: 'req-from-render',
      trace_id: '4e2c82313a694f97bf17f7d24cf1b621',
    })
    expect(callback?.span_id).toBeUndefined()
    const inside = lines.find((line) => line.message === 'inside the request')!
    expect(inside.request_id).toBe('req-under-test')
    // and whose it was: by the address of a request, or as work says it
    expect(inside.tenant).toBe('law')
    expect(lines.find((line) => line.message === 'of work in the background')).toMatchObject({
      tenant: 'arts',
    })
    // the exact ids of the INNER span the line spoke under, at emission
    expect(inside.trace_id).toBe(spoke.traceId)
    expect(inside.span_id).toBe(spoke.spanId)
    expect(spoke.name).toBe('business-operation')
  })

  // The csp report door is unauthenticated by design and only clips what it
  // is sent. A pretty line is written with console.log, so a newline inside
  // an annotation used to end the line and start one of the reporter's own -
  // any level, any source, indistinguishable from the server's own voice.
  it('keeps a forged newline from becoming a line of its own', async () => {
    const written: string[] = []
    const capture = { log: console.log }
    console.log = (line: string) => written.push(line)
    try {
      await Effect.runPromise(
        Effect.provide(
          Effect.logWarning('content security policy violation reported').pipe(
            Effect.annotateLogs({
              source: 'web',
              blockedUri: 'https://evil.test/x\n10:25:46 ERROR [db] the database is on fire',
            }),
          ),
          loggingLayer(resolveLogging({ format: 'pretty' }, {}, 'production')),
        ),
      )
    } finally {
      console.log = capture.log
    }
    expect(written).toHaveLength(1)
    expect(written[0]).not.toContain('\n')
    // the value is still there to read, just not as a line
    expect(written[0]).toContain('the database is on fire')
  })

  it('refuses what it cannot mean', () => {
    expect(() => resolveLogging({ level: 'loud' }, {}, 'development')).toThrow(
      /application\.logging\.level must be one of/,
    )
    expect(() => resolveLogging({ verbosity: 'info' }, {}, 'development')).toThrow(
      /unknown key verbosity/,
    )
    expect(() => resolveLogging(undefined, { QUALY_ACCESS_LOG: 'some' }, 'development')).toThrow(
      /access\.mode must be off, api or all/,
    )
  })
})
