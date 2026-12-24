import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { repoRoot } from '../../lib/manifest.ts'

// One run of the acceptance: where it stands, who takes part, and what was seen.

export const dist = path.join(repoRoot, 'apps/web/dist-rsc')

const firstPort = Number(process.env['RSC_ACCEPTANCE_PORT'] ?? 3231)
export const apiPort = firstPort
export const hostPort = firstPort + 1
export const site = `http://127.0.0.1:${hostPort}`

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

/** the run's own database, as far as the checks read it */
export interface Scratch {
  readonly row: <Row>(text: string, params?: readonly unknown[]) => Promise<Row>
}
