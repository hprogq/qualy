import type { Period } from '@qualy/allowance-contract'
import type { Meter } from '@qualy/allowance-contract/plugin'

// Amounts, dates and columns, as a terminal shows them and as they are typed.

const CREDIT = 1_000_000n
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const fine = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })

/** to one place where that still says something, and to none beyond it */
const rounded = (value: number) => (value < 10 ? fine : whole).format(value)

const SIZES = ['B', 'KB', 'MB', 'GB', 'TB'] as const

const sizeSaid = (bytes: bigint) => {
  let value = Number(bytes)
  let size = 0
  while (value >= 1024 && size < SIZES.length - 1) {
    value /= 1024
    size += 1
  }
  return `${rounded(value)} ${SIZES[size]}`
}

/** credits are kept in millionths, and room in bytes */
export const amountSaid = (unit: Meter['unit'], amount: bigint): string => {
  switch (unit) {
    case 'credits':
      return `${rounded(Number(amount) / Number(CREDIT))} credits`
    case 'bytes':
      return sizeSaid(amount)
    case 'count':
      return whole.format(amount)
  }
}

/** how much of how much, with a unit they share said once */
export const outOf = (unit: Meter['unit'], used: bigint, most: bigint, between: string) => {
  const [some, all] = [amountSaid(unit, used), amountSaid(unit, most)]
  const shared = all.slice(all.lastIndexOf(' '))
  return `${some.endsWith(shared) ? some.slice(0, -shared.length) : some} ${between} ${all}`
}

/** what somebody types for an amount of it */
export const amountAsked = (unit: Meter['unit']): string =>
  unit === 'credits' ? '<credits>' : unit === 'bytes' ? '<size>' : '<number>'

const SIZE = /^(\d{1,15}(?:\.\d{1,3})?)\s*(b|[kmgt]i?b)$/i

/** an amount as it was typed: null for the usual one, and nothing where it is none */
export const amountFrom = (unit: Meter['unit'], typed: string): bigint | null | undefined => {
  const said = typed.trim()
  if (said.toLowerCase() === 'default') return null
  const plain = /^\d{1,3}(?:,\d{3})+$|^\d{1,15}$/.test(said)
    ? BigInt(said.replaceAll(',', ''))
    : undefined
  if (unit === 'credits') return plain === undefined ? undefined : plain * CREDIT
  if (unit === 'count' || plain === 0n) return plain
  const size = SIZE.exec(said)
  if (size === null) return undefined
  const scale = SIZES.findIndex((name) => name === size[2]!.replace(/i/i, '').toUpperCase())
  return BigInt(Math.round(Number(size[1]) * 1024 ** scale))
}

const two = (value: number) => String(value).padStart(2, '0')

/** in the time of this machine, and saying so */
export const dateSaid = (at: Date): string => {
  const ahead = -at.getTimezoneOffset()
  const zone = `${ahead < 0 ? '-' : '+'}${two(Math.floor(Math.abs(ahead) / 60))}:${two(Math.abs(ahead) % 60)}`
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())} ${zone}`
}

/** a moment, or the end of a day on this machine; null for never */
export const dateFrom = (typed: string): Date | null | undefined => {
  const said = typed.trim()
  if (said.toLowerCase() === 'never') return null
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(said)
  if (day !== null) {
    const [year, month, date] = day.slice(1).map(Number) as [number, number, number]
    const end = new Date(year, month - 1, date, 23, 59, 59)
    // the thirtieth of February is no day, and not the second of March
    return end.getMonth() === month - 1 && end.getDate() === date ? end : undefined
  }
  // a moment says its zone, or it would be another on another machine
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/.test(said)) return undefined
  const at = new Date(said)
  return Number.isNaN(at.getTime()) ? undefined : at
}

export const periodSaid = (period: Period | null): string =>
  period === null
    ? ''
    : period.kind === 'rolling'
      ? ` in ${period.days} days`
      : ` until ${dateSaid(new Date(period.until))}`

const WIDE =
  /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|[\u{20000}-\u{3fffd}]/u

/** how many columns a terminal gives it: a Chinese character takes two */
export const widthOf = (said: string): number =>
  [...said].reduce((width, letter) => width + (WIDE.test(letter) ? 2 : 1), 0)

/** rows with every column as wide as its widest */
export const inColumns = (rows: readonly (readonly string[])[]): string[] => {
  const widths: number[] = []
  for (const row of rows)
    row.forEach((cell, at) => (widths[at] = Math.max(widths[at] ?? 0, widthOf(cell))))
  return rows.map((row) =>
    row
      .map((cell, at) =>
        at === row.length - 1 ? cell : cell + ' '.repeat(widths[at]! - widthOf(cell)),
      )
      .join('  ')
      .trimEnd(),
  )
}
