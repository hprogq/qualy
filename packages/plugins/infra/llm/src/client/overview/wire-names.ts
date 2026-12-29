// What the browser knows the ends of a wire by, and the cards they stand on.
// A page has one plug, so its places in the two columns are names enough.

export const portOf = (at: number) => `--plug-from-${String(at)}`
export const cardOf = (at: number) => `--plug-card-${String(at)}`
export const seatOf = (at: number) => `--plug-to-${String(at)}`
