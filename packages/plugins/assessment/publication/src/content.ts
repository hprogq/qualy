import { hashCanonicalJson } from '@qualy/value-schema/hash'
import type { PersonAsOf, RoundAsOf } from '@qualy/plugin-assessment/plugin'

// The copy a publication is.
//
// Taken once and kept whole: what the round consisted of, and for everybody
// in it their account with every line and the versions it was worked out from.
// Nothing shown later is worked out again, so a rule mended afterwards, a
// claim decided since or somebody renamed leaves it as it was published.
//
// Each account carries two hashes. One is of what went into it, one of all it
// says; read together with the round of the same moment they tell a record
// that has come apart from an arithmetic that answers differently today.

type Account = NonNullable<PersonAsOf['account']>

export interface FrozenAccount {
  readonly participantId: string
  readonly userId: string
  readonly displayName: string
  readonly businessNo: string | null
  readonly units: PersonAsOf['units']
  readonly total: string
  /** what each group came to, by its id */
  readonly groups: Readonly<Record<string, string>>
  /** what each question came to, by its id */
  readonly items: Readonly<Record<string, string>>
  readonly account: Account
  readonly claims: PersonAsOf['claims']
  readonly factsHash: string
  readonly contentHash: string
}

/** how the results lie, for whoever checks them over */
export interface Figures {
  readonly people: number
  readonly highest: string
  readonly lowest: string
  readonly mean: string
  readonly median: string
  /** people who came to nothing at all */
  readonly zero: number
  /** people a group's ceiling took something from */
  readonly capped: number
  readonly claims: {
    readonly counted: number
    /** decided against, given up or taken back */
    readonly uncounted: number
    /** still being reviewed at that moment, and so not in any account */
    readonly undecided: number
    /** written and not handed in, or handed back and not handed in again */
    readonly unsent: number
  }
  /** people by their total, in even steps from the lowest to the highest */
  readonly spread: readonly {
    readonly from: string
    readonly to: string
    readonly people: number
  }[]
}

/** the round of a publication: what everybody's account is read against */
export interface FrozenRound extends Omit<RoundAsOf, 'people'> {
  readonly figures: Figures
}

export interface Frozen {
  readonly round: FrozenRound
  readonly accounts: readonly FrozenAccount[]
  /** of the round and of every account in it, by participant */
  readonly hash: string
}

/** somebody whose account a rule did not come to an amount for */
export interface Unscored {
  readonly displayName: string
  readonly businessNo: string | null
  readonly items: readonly string[]
}

// amounts are whole hundredths: every line of an account is written in them
const cents = (amount: string): bigint => {
  const found = /^(-?)(\d+)\.(\d\d)$/.exec(amount)
  if (found === null) throw new Error(`not an amount in hundredths: ${amount}`)
  const size = BigInt(found[2]!) * 100n + BigInt(found[3]!)
  return found[1] === '-' ? -size : size
}
const amount = (value: bigint): string => {
  const size = value < 0n ? -value : value
  return `${value < 0n ? '-' : ''}${size / 100n}.${(size % 100n).toString().padStart(2, '0')}`
}
/** half away from zero, as amounts are rounded everywhere */
const divide = (value: bigint, by: bigint): bigint => {
  const size = value < 0n ? -value : value
  const rounded = (size * 2n + by) / (by * 2n)
  return value < 0n ? -rounded : rounded
}

/** what somebody's account came to per question, and that its lines make up its total */
export const itemsOf = (person: string, account: Account): Record<string, string> => {
  const sums = new Map<string, bigint>()
  let all = 0n
  for (const line of account.lines) {
    const value = cents(line.value)
    all += value
    if (line.itemId !== undefined) sums.set(line.itemId, (sums.get(line.itemId) ?? 0n) + value)
  }
  if (all !== cents(account.total)) {
    throw new Error(
      `the lines of ${person} make ${amount(all)}, and the account says ${account.total}`,
    )
  }
  return Object.fromEntries([...sums].map(([id, value]) => [id, amount(value)]))
}

const STEPS = 10

const spreadOf = (totals: readonly bigint[]): Figures['spread'] => {
  const lowest = totals[0]!
  const highest = totals.at(-1)!
  const step = (highest - lowest) / BigInt(STEPS) + 1n
  const steps = lowest === highest ? 1 : STEPS
  return Array.from({ length: steps }, (_, at) => {
    const from = lowest + step * BigInt(at)
    return {
      from: amount(from),
      to: amount(from + step - 1n),
      people: totals.filter((total) => total >= from && total < from + step).length,
    }
  }).filter(({ from }, at) => at === 0 || cents(from) <= highest)
}

const figuresOf = (accounts: readonly FrozenAccount[]): Figures => {
  const totals = accounts
    .map(({ total }) => cents(total))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const count = BigInt(totals.length)
  const middle = totals.length >> 1
  const claims = accounts.flatMap((one) => one.claims)
  const standing = (...statuses: string[]) =>
    claims.filter(({ status }) => statuses.includes(status)).length
  return {
    people: accounts.length,
    highest: amount(totals.at(-1)!),
    lowest: amount(totals[0]!),
    mean: amount(
      divide(
        totals.reduce((sum, one) => sum + one, 0n),
        count,
      ),
    ),
    median: amount(
      totals.length % 2 === 1 ? totals[middle]! : divide(totals[middle - 1]! + totals[middle]!, 2n),
    ),
    zero: totals.filter((total) => total === 0n).length,
    capped: accounts.filter(({ account }) =>
      account.lines.some(({ kind, value }) => kind === 'group-adjustment' && value.startsWith('-')),
    ).length,
    claims: {
      counted: standing('approved'),
      uncounted: standing('rejected', 'voided'),
      undecided: standing('in_review'),
      unsent: standing('draft', 'needs_revision'),
    },
    spread: spreadOf(totals),
  }
}

const factsHashOf = (claims: PersonAsOf['claims']): string =>
  hashCanonicalJson(
    // what a claim came to is worked out, and not one of the facts
    [...claims].sort(byEntry).map(({ worth: _worth, ...facts }) => facts),
  )

const byEntry = (a: { entryId: string }, b: { entryId: string }) => (a.entryId < b.entryId ? -1 : 1)

/** the copy, or everybody it cannot be taken for */
export const freeze = (round: RoundAsOf): Frozen | { readonly unscored: readonly Unscored[] } => {
  const { people, ...rest } = round
  const titles = new Map(round.items.map(({ id, title }) => [id, title]))
  const unscored: Unscored[] = []
  const accounts: FrozenAccount[] = []
  for (const { unscorable, claims, account, ...person } of people) {
    if (account === null) {
      unscored.push({
        displayName: person.displayName,
        businessNo: person.businessNo,
        items: unscorable.map((id) => titles.get(id) ?? id),
      })
      continue
    }
    const content = {
      ...person,
      total: account.total,
      groups: Object.fromEntries(account.groups.map(({ groupId, final }) => [groupId, final])),
      items: itemsOf(person.participantId, account),
      account,
      claims: [...claims].sort(byEntry),
    }
    accounts.push({
      ...content,
      factsHash: factsHashOf(claims),
      contentHash: hashCanonicalJson(content),
    })
  }
  if (unscored.length > 0) return { unscored }
  const frame: FrozenRound = { ...rest, figures: figuresOf(accounts) }
  return { round: frame, accounts, hash: hashOf(frame, accounts) }
}

/** whether an account still says what it said when it was taken */
export const isIntact = ({ factsHash, contentHash, ...content }: FrozenAccount): boolean =>
  hashCanonicalJson(content) === contentHash && factsHashOf(content.claims) === factsHash

/** the same of a whole copy: every account in it, and that they are the ones it was taken with */
export const isWhole = ({ round, accounts, hash }: Frozen): boolean =>
  accounts.every(isIntact) && hashOf(round, accounts) === hash

const hashOf = (round: FrozenRound, accounts: Frozen['accounts']): string =>
  hashCanonicalJson({
    round,
    accounts: accounts.map(({ participantId, contentHash }) => [participantId, contentHash]),
  })

/** somebody in one of two makings of a round, as far as telling them apart needs */
export interface Held {
  readonly participantId: string
  readonly displayName: string
  readonly businessNo: string | null
  readonly factsHash: string
  /** null where a rule did not come to an amount for them */
  readonly account: Account | null
}

export const heldOf = (round: RoundAsOf): readonly Held[] =>
  round.people.map(({ participantId, displayName, businessNo, claims, account }) => ({
    participantId,
    displayName,
    businessNo,
    factsHash: factsHashOf(claims),
    account,
  }))

export interface Difference {
  readonly participantId: string
  readonly displayName: string
  readonly businessNo: string | null
  /** in only one of the two, not to be added up in the other, or come to something else */
  readonly kind: 'joined' | 'left' | 'unscored' | 'changed'
  readonly from: string | null
  readonly to: string | null
  /** an amount of theirs is not the same, be it the total or a part of it */
  readonly amounts: boolean
  /** what it is worked out from is not the same: a claim, its version, its determination */
  readonly facts: boolean
}

/** all an account comes to, and nothing it is called, which may be reworded */
const amountsOf = ({ total, groups, lines }: Account): string =>
  JSON.stringify([
    total,
    groups.map(({ groupId, final }) => `${groupId} ${final}`).sort(),
    lines
      // a line that comes to nothing says something about a claim, not the sum
      .filter(({ value }) => cents(value) !== 0n)
      .map(({ kind, value, itemId, provenance }) =>
        [kind, itemId ?? '', provenance?.entryId ?? '', value].join(' '),
      )
      .sort(),
  ])

/** everybody who is not the same in two makings of a round, the largest differences first */
export const differencesOf = (
  from: readonly Held[],
  to: readonly Held[],
): readonly Difference[] => {
  const others = new Map(to.map((one) => [one.participantId, one]))
  const found: Difference[] = []
  for (const { participantId, displayName, businessNo, ...one } of from) {
    const other = others.get(participantId)
    others.delete(participantId)
    const person = { participantId, displayName, businessNo, from: one.account?.total ?? null }
    if (other === undefined) {
      found.push({ ...person, kind: 'left', to: null, amounts: true, facts: true })
      continue
    }
    const facts = other.factsHash !== one.factsHash
    if (other.account === null) {
      found.push({ ...person, kind: 'unscored', to: null, amounts: one.account !== null, facts })
      continue
    }
    const amounts = one.account === null || amountsOf(one.account) !== amountsOf(other.account)
    if (amounts || facts) {
      found.push({ ...person, kind: 'changed', to: other.account.total, amounts, facts })
    }
  }
  for (const { participantId, displayName, businessNo, account } of others.values()) {
    found.push({
      participantId,
      displayName,
      businessNo,
      kind: 'joined',
      from: null,
      to: account?.total ?? null,
      amounts: true,
      facts: true,
    })
  }
  const size = ({ from: one, to: other }: Difference) => {
    const by = cents(other ?? '0.00') - cents(one ?? '0.00')
    return by < 0n ? -by : by
  }
  return found.sort((a, b) =>
    size(a) === size(b)
      ? a.displayName.localeCompare(b.displayName, 'zh') ||
        (a.participantId < b.participantId ? -1 : 1)
      : size(a) < size(b)
        ? 1
        : -1,
  )
}

/** whether two makings asked and added up the same, whatever they call it */
export const sameFrame = (
  a: Pick<RoundAsOf, 'groups' | 'items'>,
  b: Pick<RoundAsOf, 'groups' | 'items'>,
): boolean => {
  const rules = ({ groups, items }: Pick<RoundAsOf, 'groups' | 'items'>) =>
    hashCanonicalJson({
      groups: groups.map(({ name: _name, order: _order, ...group }) => group).sort(byId),
      items: items
        .map(({ id, status, groupId, revisionId, planHash }) => ({
          id,
          status,
          groupId,
          revisionId,
          planHash,
        }))
        .sort(byId),
    })
  return rules(a) === rules(b)
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1)
