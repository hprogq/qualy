/** points as they are read: two places, and a true minus sign */
export const points = (value: string | number): string => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return String(value)
  return parsed < 0 ? `−${(-parsed).toFixed(2)}` : parsed.toFixed(2)
}
