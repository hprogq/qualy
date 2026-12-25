// Amounts are whole hundredths: every line of an account is written in them,
// and a round's largest total is far inside what a number holds exactly.

/** an amount as an account writes it, in hundredths */
export const centsOf = (amount: string): number => {
  const found = /^(-?)(\d+)\.(\d\d)$/.exec(amount)
  if (found === null) throw new Error(`not an amount in hundredths: ${amount}`)
  const size = Number(found[2]) * 100 + Number(found[3])
  return found[1] === '-' ? -size : size
}

/** and written again; what falls between two hundredths goes half away from zero */
export const amountOf = (cents: number): string => {
  const size = Math.round(Math.abs(cents))
  const whole = `${String(Math.floor(size / 100))}.${String(size % 100).padStart(2, '0')}`
  return cents < 0 && size > 0 ? `-${whole}` : whole
}
