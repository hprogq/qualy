/** what the office does in a round: records by hand, brings in a file, takes back, determines anew */
export const OFFICE_ACT_KINDS = ['recorded', 'imported', 'revoked', 'anew'] as const
export type OfficeActKind = (typeof OFFICE_ACT_KINDS)[number]
