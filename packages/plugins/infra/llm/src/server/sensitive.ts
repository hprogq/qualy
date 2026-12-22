// What nobody should hand to a provider in a message: the number that
// identifies a person in law, and a key that opens a system.
//
// Only what has a fixed form that can be checked. A name is not looked for: it
// has no form, and a guess would refuse ordinary sentences.

export interface Sensitive {
  readonly kind: 'identity' | 'secret'
  /** enough to find it by, and too little to be of use to anybody else */
  readonly excerpt: string
}

const WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]
const CHECK = '10X98765432'
/** the first two digits: a province, a region, or a permit issued to a resident from one */
const REGION = /^(?:1[1-5]|2[1-3]|3[1-7]|4[1-6]|5[0-4]|6[1-5]|71|8[1-3]|91)/

/** a resident identity number (GB 11643): a region, a day of birth and a check digit that agree */
const identity = (digits: string): boolean => {
  const month = Number(digits.slice(10, 12))
  const born = new Date(
    Date.UTC(Number(digits.slice(6, 10)), month - 1, Number(digits.slice(12, 14))),
  )
  // a day that is not in its month rolls over into the next one
  if (!REGION.test(digits) || born.getUTCMonth() !== month - 1) return false
  const sum = WEIGHTS.reduce((total, weight, at) => total + weight * Number(digits[at]), 0)
  return CHECK[sum % 11] === digits[17]
}

const NUMBER = /(?<![\d.])[1-9]\d{5}[ -]?(?:18|19|20)\d{6}[ -]?\d{3}[\dXx](?![\dXx])/g

/** keys by the marks their issuers put on them */
const KEYS = [
  /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/g,
  // model providers; the digit keeps out a long hyphenated word
  /(?<![\w-])sk-(?=[\w-]*\d)(?=[\w-]*[A-Za-z0-9]{16})[\w-]{20,}/g,
  /(?<!\w)(?:AKIA|ASIA)[0-9A-Z]{16}(?!\w)/g,
  /(?<!\w)LTAI[0-9A-Za-z]{12,26}(?!\w)/g,
  /(?<!\w)AKID[0-9A-Za-z]{13,40}(?!\w)/g,
  /(?<!\w)AIza[\w-]{35}(?![\w-])/g,
  /(?<!\w)(?:gh[pousr]_[0-9A-Za-z]{36,}|github_pat_\w{40,})/g,
  /(?<!\w)xox[abprs]-[0-9A-Za-z-]{20,}/g,
  // a signed token: two JSON objects and a signature
  /(?<![\w-])eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/g,
]

/** what of that is in a text, each once, in the order it stands there */
export const sensitiveIn = (text: string): readonly Sensitive[] => {
  // full-width digits are the same digits
  const plain = text.normalize('NFKC')
  const found = [
    ...[...plain.matchAll(NUMBER)].flatMap(({ index, 0: match }) => {
      const digits = match.replace(/[ -]/g, '').toUpperCase()
      return identity(digits)
        ? [
            {
              index,
              kind: 'identity' as const,
              excerpt: digits.slice(0, 4) + '…' + digits.slice(-4),
            },
          ]
        : []
    }),
    ...KEYS.flatMap((form) =>
      [...plain.matchAll(form)].map(({ index, 0: match }) => ({
        index,
        kind: 'secret' as const,
        excerpt: (match.startsWith('-') ? 'PRIVATE KEY' : match.slice(0, 7)) + '…',
      })),
    ),
  ].sort((a, b) => a.index - b.index)
  return [...new Map(found.map(({ kind, excerpt }) => [excerpt, { kind, excerpt }])).values()]
}
