/**
 * What the makers of MoonBit publish of the one build everything here is of.
 *
 * The compiler comes from npm and says which build it is of behind the `+` of
 * its version. The standard library and the native tools of that same build
 * come from their own download host, each held to the hash written here: a
 * compiler only reads the library of its own day, and a language server of
 * another day would offer what the compiler does not have.
 *
 * To move to another build: raise `@moonbit/moonc-worker`, write the native
 * version with the same revision here, take the hashes from the host (it has
 * a `.sha256` beside every archive of tools), and make the library again.
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const BUILD = '0.10.22+124d61d05'

const HOST = 'https://cli.moonbitlang.com'
const named = encodeURIComponent(BUILD)

interface Download {
  readonly at: string
  readonly sha256: string
}

/** the standard library, as sources */
export const SOURCES: Download = {
  at: `cores/core-${named}.tar.gz`,
  sha256: 'a22977f3d346e4a189fe521b2d265b2fbb6c00e3ff80342246fb6f8f26c9f156',
}

/** the native tools, by the platform node says it runs on */
export const TOOLS: Readonly<Partial<Record<string, Download>>> = {
  'linux-x64': {
    at: `binaries/${named}/moonbit-linux-x86_64.tar.gz`,
    sha256: 'aeb78ded1d5e25185ed788328cacef5e843a9ab923145523b7652e8d082f74fb',
  },
  'linux-arm64': {
    at: `binaries/${named}/moonbit-linux-aarch64.tar.gz`,
    sha256: '83a5d254c61ec04318c1829dc309b21ab25baee7402e164538775371c40ea5b1',
  },
  'darwin-arm64': {
    at: `binaries/${named}/moonbit-darwin-aarch64.tar.gz`,
    sha256: '5c57025f0db4a90261eebeb880e542003cdae05033b9506233e282586f81329a',
  },
}

const cache = (): string =>
  path.join(process.env.XDG_CACHE_HOME ?? path.join(os.homedir(), '.cache'), 'qualy', 'moonbit')

const hashOf = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** a published file, held to its hash; fetched once and kept outside the repository */
export const download = async ({ at, sha256 }: Download): Promise<string> => {
  const file = path.join(cache(), sha256)
  if (fs.existsSync(file) && hashOf(fs.readFileSync(file)) === sha256) return file
  const url = `${HOST}/${at}`
  console.log(`fetching ${url}`)
  const answer = await fetch(url)
  if (!answer.ok) throw new Error(`${url} answered ${String(answer.status)}`)
  const bytes = Buffer.from(await answer.arrayBuffer())
  const found = hashOf(bytes)
  if (found !== sha256) throw new Error(`${url} is another file than it was: ${found}`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  // whole or not at all: another run may be looking
  const part = `${file}.${String(process.pid)}`
  fs.writeFileSync(part, bytes)
  fs.renameSync(part, file)
  return file
}

/** an archive's files, or the ones named, in a directory that is there afterwards */
export const unpack = (archive: string, into: string, members: readonly string[] = []): void => {
  fs.mkdirSync(into, { recursive: true })
  execFileSync('tar', ['-xzf', archive, '-C', into, ...members.map((one) => `./${one}`)])
}

/** something done in a directory of its own, which is gone afterwards */
export const inScratch = async <A>(work: (directory: string) => Promise<A>): Promise<A> => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-moonbit-'))
  try {
    return await work(directory)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
}
