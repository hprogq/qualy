/**
 * Whether something is a day of the calendar, as `2025-03-08`. The thirtieth
 * of February is none, and a parser that is polite about it moves it on.
 */
export const isDay = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false
  const moment = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(moment.getTime()) && moment.toISOString().startsWith(value)
}
