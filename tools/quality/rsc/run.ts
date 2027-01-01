import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { repoRoot } from '../../lib/manifest.ts'

// One run of the acceptance: where it stands, who takes part, and what was seen.

export const dist = path.join(repoRoot, 'apps/web/dist-rsc')

const firstPort = Number(process.env['RSC_ACCEPTANCE_PORT'] ?? 3231)
export const apiPort = firstPort
export const hostPort = firstPort + 1
export const site = `http://127.0.0.1:${hostPort}`
/** the one institution of the run, which is who an IP address is taken for */
export const institution = 'acceptance'
/** the address of the deployment itself, where an institution is chosen */
export const entrance = `http://localhost:${hostPort}`
/** and that of an institution beneath it, whether or not there is one */
export const addressOf = (slug: string) => `http://${slug}.localhost:${hostPort}`

const password = () => randomBytes(18).toString('base64url')
export const accounts = {
  admin: { email: 'admin@example.edu', password: password() },
  student: { email: 'student@example.edu', password: password() },
}

/** what was checked, and what was seen when it was not as asked */
export const results: { readonly name: string; readonly ok: boolean; readonly detail?: string }[] =
  []
export const check = (name: string, ok: boolean, detail?: unknown) => {
  results.push({ name, ok, ...(ok ? {} : { detail: JSON.stringify(detail) }) })
}

/** the words of the steps asked for; none asks for all of them */
const asked = process.argv.slice(2)

/**
 * One part of the acceptance. A part that stops is a check that failed, and
 * the ones after it are still made: they stand on data of their own.
 */
export const step = async (name: string, run: () => Promise<unknown>) => {
  if (asked.length > 0 && !asked.some((word) => name.includes(word))) return
  const from = Date.now()
  try {
    await run()
  } catch (error) {
    check(`${name}: goes through to its end`, false, String(error).slice(0, 600))
  }
  console.log(`${name}  ${((Date.now() - from) / 1000).toFixed(1)}s`)
}

/** the run's own database, as far as the checks read it */
export interface Scratch {
  readonly row: <Row>(text: string, params?: readonly unknown[]) => Promise<Row>
}
