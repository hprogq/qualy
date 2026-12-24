import fs from 'node:fs'
import path from 'node:path'
import type { Page } from 'playwright'

// A page as axe-core reads it against WCAG 2.1 A and AA.
//
// The shell's content security policy refuses injected script, which is what
// axe is, so a journey that asks for this has a context that passes over it
// (`bypassCSP`); nothing else about the page is changed.

const axe = fs.readFileSync(
  path.resolve(import.meta.dirname, '../../node_modules/axe-core/axe.min.js'),
  'utf8',
)

interface Violation {
  readonly id: string
  readonly impact: string | null
  readonly help: string
  readonly nodes: { readonly target: readonly string[]; readonly summary?: string }[]
}

const audit = async (page: Page): Promise<Violation[]> => {
  await page.addScriptTag({ content: axe })
  return page.evaluate(async () => {
    const result = await (
      window as unknown as {
        axe: { run: (context: unknown, options: unknown) => Promise<{ violations: Violation[] }> }
      }
    ).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      // An experimental rule that takes all the words of a row for the label it
      // is opened by. A row that is called by its name, and described by the
      // rest of what it says, is what it calls a mismatch.
      rules: { 'label-content-name-mismatch': { enabled: false } },
    })
    return result.violations.map(({ id, impact, help, nodes }) => ({
      id,
      impact,
      help,
      // axe's own node shape, which says why each one fails
      nodes: (nodes as unknown as { target: unknown[]; failureSummary?: string }[]).map(
        ({ target, failureSummary }) => ({ target: target.map(String), summary: failureSummary }),
      ),
    }))
  })
}

/** what axe finds serious or critical on the page, by the name of the rule, and everything it finds said aloud */
export const graveViolations = async (page: Page, named: string): Promise<string[]> => {
  const violations = await audit(page)
  const report = violations.map(
    (one) =>
      `${one.impact ?? '?'} ${one.id} (${String(one.nodes.length)}): ${one.help} - ${one.nodes[0]?.target.join(' ') ?? ''} ${one.nodes[0]?.summary?.replace(/\s+/g, ' ').slice(0, 220) ?? ''}`,
  )
  console.log(`${named}:\n  ${report.join('\n  ') || 'none'}`)
  return violations
    .filter((one) => one.impact === 'serious' || one.impact === 'critical')
    .map((one) => one.id)
}
