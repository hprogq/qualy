import { createHash } from 'node:crypto'
import { Client } from 'pg'

// Every statement with values, sent under a name made from its text, so the
// database keeps what it worked out about it.
//
// A seeding run asks the same few hundred statements a million times over, on
// one connection. Sent without a name, each is planned anew, and planning a
// join of nine tables takes longer than running it: three quarters of what
// the database did in a run was planning. For the seeder's process alone; the
// served product does not come through here.

type Asked = string | { readonly text?: string; readonly name?: string; readonly values?: unknown }

let kept = false

export const keepPlans = () => {
  if (kept) return
  kept = true
  const names = new Map<string, string>()
  const nameOf = (text: string) => {
    const known = names.get(text)
    if (known !== undefined) return known
    const name = createHash('sha1').update(text).digest('hex')
    names.set(text, name)
    return name
  }
  const query = Client.prototype.query as (this: Client, ...args: unknown[]) => unknown
  Client.prototype.query = function (this: Client, ...args: unknown[]) {
    const asked = args[0] as Asked
    const text = typeof asked === 'string' ? asked : asked.text
    const values = typeof asked === 'string' ? args[1] : (asked.values ?? args[1])
    // a cursor is a statement of its own kind, and carries its own text
    const plain = typeof asked === 'string' || (!('submit' in asked) && asked.name === undefined)
    if (plain && text !== undefined && Array.isArray(values)) {
      const named = { name: nameOf(text), text }
      args[0] = typeof asked === 'string' ? named : { ...asked, ...named }
    }
    return query.apply(this, args)
  } as typeof Client.prototype.query
}
