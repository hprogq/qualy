import { ConfigProvider, Effect, Exit, Cause } from 'effect'
import { describe, expect, it } from 'vitest'
import {
  addressedAt,
  addressesFromEnvironment,
  addressOf,
  isSlug,
  type Addresses,
} from '../src/address.ts'

const site: Addresses = { base: new URL('https://qualy.example.edu') }
const machine: Addresses = { base: new URL('http://localhost:5180'), atIp: 'law' }
const institution = (slug: string) => ({ kind: 'institution', slug })
const entrance = { kind: 'entrance' }
const nowhere = { kind: 'nowhere' }

describe('where a request is', () => {
  it.each([
    ['law.qualy.example.edu', institution('law')],
    // however it is written, and whatever port it came to
    ['LAW.Qualy.Example.edu:443', institution('law')],
    ['law.qualy.example.edu.', institution('law')],
    ['fine-arts-2.qualy.example.edu', institution('fine-arts-2')],
    ['qualy.example.edu', entrance],
    ['qualy.example.edu:8443', entrance],
    // one label and no more
    ['a.law.qualy.example.edu', nowhere],
    ['-law.qualy.example.edu', nowhere],
    ['example.edu', nowhere],
    ['notqualy.example.edu', nowhere],
    ['qualy.example.edu.evil.example', nowhere],
    ['203.0.113.7', nowhere],
    ['[2001:db8::1]:443', nowhere],
    ['', nowhere],
    ['bad host', nowhere],
    [undefined, nowhere],
  ])('%s', (host, where) => {
    expect(addressedAt(site, host)).toEqual(where)
  })

  it.each([
    ['localhost:5180', entrance],
    ['law.localhost:5180', institution('law')],
    ['arts.localhost:5180', institution('arts')],
    // an IP address is the one institution named for it, and a name never is
    ['192.168.1.20:5180', institution('law')],
    ['127.0.0.1:3000', institution('law')],
    ['[::1]:3000', institution('law')],
    ['example.com', nowhere],
  ])('on a machine with one institution for its IP address: %s', (host, where) => {
    expect(addressedAt(machine, host)).toEqual(where)
  })
})

describe('the address of an institution', () => {
  it('stands before the deployment’s own, port and all', () => {
    expect(addressOf(site, 'law')?.href).toBe('https://law.qualy.example.edu/')
    expect(addressOf(machine, 'arts')?.href).toBe('http://arts.localhost:5180/')
    // and leads back to it
    expect(addressedAt(machine, addressOf(machine, 'arts')!.host)).toEqual(institution('arts'))
  })

  it('is the deployment’s own where that is only an IP address, for the one it is named for', () => {
    const bare: Addresses = { base: new URL('http://192.168.1.20:5198'), atIp: 'law' }
    expect(addressOf(bare, 'law')?.href).toBe('http://192.168.1.20:5198/')
    expect(addressOf(bare, 'arts')).toBeUndefined()
  })

  it('is made of what a hostname can be', () => {
    expect(['law', 'fine-arts', '2'].every(isSlug)).toBe(true)
    expect(['', 'Law', 'a--b', '-a', 'a_b', 'a.b', 'x'.repeat(64)].some(isSlug)).toBe(false)
  })
})

describe('what the environment says of it', () => {
  const read = (env: Record<string, string>) =>
    Effect.runPromiseExit(
      addressesFromEnvironment.pipe(
        Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env }))),
      ),
    )

  it('is the vite server of a development machine, and no institution for an IP address', async () => {
    const exit = await read({ QUALY_PUBLIC_URL: ' ', QUALY_TENANT: '' })
    expect(Exit.isSuccess(exit) && [exit.value.base.href, exit.value.atIp]).toEqual([
      'http://localhost:5180/',
      undefined,
    ])
  })

  it('is taken as it is said', async () => {
    const exit = await read({
      NODE_ENV: 'production',
      QUALY_PUBLIC_URL: 'https://qualy.example.edu/',
      QUALY_TENANT: 'law',
    })
    expect(Exit.isSuccess(exit) && [exit.value.base.origin, exit.value.atIp]).toEqual([
      'https://qualy.example.edu',
      'law',
    ])
  })

  it.each([
    [{ NODE_ENV: 'production' }, 'must be set in production'],
    [{ NODE_ENV: 'production', QUALY_PUBLIC_URL: 'http://qualy.example.edu' }, 'must be https'],
    [{ QUALY_PUBLIC_URL: 'qualy.example.edu' }, 'absolute http(s) origin'],
    [{ QUALY_PUBLIC_URL: 'https://qualy.example.edu/app' }, 'absolute http(s) origin'],
    [{ QUALY_PUBLIC_URL: 'https://u:p@qualy.example.edu' }, 'absolute http(s) origin'],
    [{ QUALY_TENANT: 'Law School' }, 'QUALY_TENANT names'],
  ])('and refused where it says nothing that can be used: %o', async (env, why) => {
    const exit = await read(env)
    expect(Exit.isFailure(exit) && Cause.pretty(exit.cause)).toContain(why)
  })
})
