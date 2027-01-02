import { Cause, ConfigProvider, Effect, Exit, Layer, Redacted } from 'effect'
import { describe, expect, it } from 'vitest'
import {
  PROFILES,
  PROVIDER_RECORDS,
  coveredEndpoint,
  permits,
  productionReady,
  recordSettled,
  profileByCode,
} from '../src/profiles.ts'
import { config, inForce, LlmConfig, creditMicros } from '../src/server/config.ts'

// What a deployment has to say for the gateway, and what it is told back.
//
// The line these suites hold: a model name nobody knows stops the server,
// because guessing would send data to a recipient the operator did not
// name; a missing key does not, because a product without models is still
// a product.

const configured = (manifest: unknown, env: Record<string, string>) =>
  Effect.runPromiseExit(
    Effect.flatMap(LlmConfig, Effect.succeed).pipe(
      Effect.provide(
        config(manifest, { manifestDir: '/somewhere' }).pipe(
          Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env }))),
        ),
      ),
    ),
  )

describe('gateway configuration', () => {
  it('reads keys and endpoints from the environment, and leaves a provider without one unconfigured', async () => {
    const exit = await configured(
      { profile: 'bailian/qwen4-max' },
      {
        QUALY_LLM_BAILIAN_API_KEY: ' sk-bailian ',
        QUALY_LLM_BAILIAN_BASE_URL: 'https://ws-x.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/',
      },
    )
    if (!Exit.isSuccess(exit)) throw new Error(Cause.pretty(exit.cause))
    const settings = exit.value
    const bailian = settings.providers.get('bailian')!
    expect('apiUrl' in bailian && bailian.apiUrl).toBe(
      'https://ws-x.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
    )
    expect('apiKey' in bailian && Redacted.value(bailian.apiKey)).toBe('sk-bailian')
    expect(settings.providers.get('tokenhub')).toEqual({
      refusal: 'QUALY_LLM_TOKENHUB_API_KEY is not set',
    })
    expect(settings.defaultProfile.code).toBe('bailian/qwen4-max')
    expect(settings.budgets).toEqual({
      callMicros: 200_000_000n,
      tenantMicros: 40_000_000_000n,
      personMicros: 1_000_000_000n,
      tenantWindowDays: 30,
    })
  })

  it('takes whoever runs the deployment whole or not at all', async () => {
    const said = {
      QUALY_OPERATOR_ID: 'example-operator',
      QUALY_OPERATOR_NAME: 'Example Operator',
      QUALY_OPERATOR_CONTACT: 'ai@example.test',
    }
    const manifest = { profile: 'bailian/qwen4-max' }
    const whole = await configured(manifest, said)
    if (!Exit.isSuccess(whole)) throw new Error(Cause.pretty(whole.cause))
    expect(whole.value.operatorId).toBe('example-operator')
    expect(whole.value.operator?.name).toBe('Example Operator')
    // without the identifier nobody could open anything, and nothing would say why
    for (const missing of Object.keys(said)) {
      const { [missing as keyof typeof said]: _, ...rest } = said
      const exit = await configured(manifest, rest)
      expect(Exit.isFailure(exit) ? Cause.pretty(exit.cause) : 'it started', missing).toContain(
        'QUALY_OPERATOR',
      )
    }
    expect(Exit.isSuccess(await configured(manifest, {}))).toBe(true)
  })

  it('lets a deployment name other models beside the manifest, and refuses what nobody knows', async () => {
    const manifest = {
      profile: 'bailian/qwen4-max',
      profiles: { 'mail.sorting': 'bailian/qwen3.8-flash', 'x.y': 'tokenhub/hy4' },
    }
    const named = (said: unknown) =>
      configured(manifest, {
        QUALY_LLM_MODELS: typeof said === 'string' ? said : JSON.stringify(said),
      })
    const moved = await named({
      profile: 'tokenhub/hy4',
      profiles: { 'mail.sorting': 'tokenhub/hy4-flash' },
      next: { from: '2099-01-15', profile: 'bailian/qwen4-max' },
    })
    if (!Exit.isSuccess(moved)) throw new Error(Cause.pretty(moved.cause))
    const { defaultProfile, featureProfiles, next } = moved.value
    expect(defaultProfile.code).toBe('tokenhub/hy4')
    // what it does not name stays as the manifest has it
    expect([...featureProfiles].map(([feature, { code }]) => [feature, code])).toEqual([
      ['mail.sorting', 'tokenhub/hy4-flash'],
      ['x.y', 'tokenhub/hy4'],
    ])
    expect(next?.models.defaultProfile.code).toBe('bailian/qwen4-max')

    for (const said of ['{', { profil: 'tokenhub/hy4' }, { budgets: { call: 9 } }]) {
      const refused = await named(said)
      expect(Exit.isFailure(refused) && Cause.pretty(refused.cause)).toContain('QUALY_LLM_MODELS')
    }
    const typo = await named({ profile: 'bailian/qwen-max-typo' })
    expect(Exit.isFailure(typo) && Cause.pretty(typo.cause)).toContain('profile names')
    const single = await configured({ profiles: { 'x.y': 'nobody/model' } }, {})
    expect(Exit.isFailure(single) && Cause.pretty(single.cause)).toContain('x.y names')
  })

  it('has other models take over at the moment that is named, and leaves the rest as it is', async () => {
    const exit = await configured(
      {
        profile: 'bailian/qwen4-max',
        profiles: { 'mail.sorting': 'bailian/qwen3.8-flash', 'mail.sorting:read': 'tokenhub/hy4' },
        next: { from: '2099-01-15', profiles: { 'mail.sorting': 'tokenhub/hy4-flash' } },
      },
      {},
    )
    if (!Exit.isSuccess(exit)) throw new Error(Cause.pretty(exit.cause))
    const settings = exit.value
    // the day begins as it does where the agreement is under the law
    const day = Date.parse('2099-01-15T00:00:00+08:00')
    expect(settings.next?.from.getTime()).toBe(day)
    const answers = (at: number) => {
      const { defaultProfile, featureProfiles } = inForce(settings, at)
      return [defaultProfile, ...featureProfiles.values()].map(({ code }) => code)
    }
    expect(answers(day - 1)).toEqual(['bailian/qwen4-max', 'bailian/qwen3.8-flash', 'tokenhub/hy4'])
    expect(answers(day)).toEqual(['bailian/qwen4-max', 'tokenhub/hy4-flash', 'tokenhub/hy4'])
    // and nothing is planned any more once it has
    expect(inForce(settings, day).next).toBeUndefined()

    for (const from of ['soon', '2099-13-01', '2099-01-15T08:00']) {
      expect(Exit.isFailure(await configured({ next: { from } }, {}))).toBe(true)
    }
  })

  it('never reaches the development-only provider from a production server', async () => {
    const exit = await configured(
      {},
      { NODE_ENV: 'production', QUALY_LLM_OPENAI_API_KEY: 'sk-openai' },
    )
    expect(Exit.isSuccess(exit) && exit.value.providers.get('openai')).toEqual({
      refusal: 'not used in production',
    })
  })

  it('reaches a provider from a production server only at an endpoint its record covers', async () => {
    const covered = await configured(
      {},
      {
        NODE_ENV: 'production',
        QUALY_LLM_BAILIAN_API_KEY: 'sk-bailian',
        QUALY_LLM_BAILIAN_BASE_URL: 'https://ws-x.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
      },
    )
    expect(Exit.isSuccess(covered) && 'apiUrl' in covered.value.providers.get('bailian')!).toBe(
      true,
    )

    for (const url of [
      'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
      'https://ws-x.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1',
      'http://dashscope.aliyuncs.com/compatible-mode/v1',
      'https://proxy.example.test/compatible-mode/v1',
    ]) {
      const exit = await configured(
        {},
        {
          NODE_ENV: 'production',
          QUALY_LLM_BAILIAN_API_KEY: 'sk-bailian',
          QUALY_LLM_BAILIAN_BASE_URL: url,
        },
      )
      expect(Exit.isSuccess(exit) && exit.value.providers.get('bailian')).toEqual({
        refusal: 'the bailian endpoint is not one its record covers',
      })
    }
    // a development server may point anywhere: it sends only what development may
    const development = await configured(
      {},
      {
        QUALY_LLM_BAILIAN_API_KEY: 'sk-bailian',
        QUALY_LLM_BAILIAN_BASE_URL: 'https://proxy.example.test/compatible-mode/v1',
      },
    )
    expect(
      Exit.isSuccess(development) && 'apiUrl' in development.value.providers.get('bailian')!,
    ).toBe(true)
    expect(coveredEndpoint('bailian', 'https://dashscope.aliyuncs.com/compatible-mode/v1')).toBe(
      'cn-beijing',
    )
  })

  it('is told how much may go out for what nobody waits for, or holds nothing back', async () => {
    const rate = async (said?: string) => {
      const env = said === undefined ? {} : { QUALY_LLM_BACKGROUND_UPLOAD_MBPS: said }
      const exit = await configured({}, env as Record<string, string>)
      return Exit.isSuccess(exit) ? exit.value.backgroundUploadBytes : Cause.pretty(exit.cause)
    }
    expect(await rate()).toBeNull()
    expect(await rate(' 2 ')).toBe(250_000)
    expect(await rate('0.5')).toBe(62_500)
    for (const wrong of ['0', '-1', 'fast', '2 Mbps']) {
      expect(await rate(wrong)).toContain('QUALY_LLM_BACKGROUND_UPLOAD_MBPS')
    }
  })

  it('takes limits in whole credits and nothing else', async () => {
    for (const call of ['200', 2.5, 0, -1]) {
      const exit = await configured({ budgets: { call } }, {})
      expect(Exit.isFailure(exit) && Cause.pretty(exit.cause)).toContain('"call"')
    }
    expect(creditMicros(200)).toBe(200_000_000n)
  })
})

describe('model profiles', () => {
  it('sends people’s data to the models that were decided on for it, and to no other', () => {
    for (const profile of PROFILES) {
      const decided = profile.provider !== 'openai'
      expect(permits(profile, 'development', 'personal'), profile.code).toBe(decided)
      expect(permits(profile, 'production', 'personal'), profile.code).toBe(decided)
    }
  })

  it('clears no model for production until its terms are recorded and it is approved, separately', () => {
    for (const profile of PROFILES) {
      expect(productionReady(profile)).toBe(
        recordSettled(profile.provider) && profile.production !== null && !profile.developmentOnly,
      )
      if (profile.developmentOnly) expect(permits(profile, 'production', 'synthetic')).toBe(false)
    }
    const chosen = profileByCode('bailian/qwen4-max')!
    expect(productionReady(chosen)).toBe(true)
    expect(productionReady({ ...chosen, production: null })).toBe(false)
    expect(productionReady({ ...chosen, provider: 'openai' })).toBe(false)
  })

  it('has the terms of both providers in use, and of no other', () => {
    for (const provider of ['bailian', 'tokenhub'] as const) {
      expect(PROVIDER_RECORDS[provider]!.open).toEqual([])
      expect(recordSettled(provider)).toBe(true)
    }
    expect(recordSettled('openai')).toBe(false)
    // where inference runs is the provider's to say, and is not claimed here
    expect(profileByCode('bailian/qwen4-max')!.inference).toBeNull()
  })

  it('sends the development provider made-up data and published rules only', () => {
    for (const profile of PROFILES.filter((one) => one.developmentOnly)) {
      expect(profile.dataClasses).toEqual(['synthetic', 'public'])
      expect(permits(profile, 'development', 'tenant_content')).toBe(false)
    }
  })

  it('names each profile by provider and model, once', () => {
    const codes = PROFILES.map((profile) => profile.code)
    expect(new Set(codes).size).toBe(codes.length)
    for (const profile of PROFILES)
      expect(profile.code).toBe(`${profile.provider}/${profile.model}`)
  })
})
