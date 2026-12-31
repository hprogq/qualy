// What a question goes by besides the rule written on it, in the words it is
// saved in: as it is sent with the question, and as every version of the
// question keeps it.

/** what it stands under in a version of a question */
export const PART = '@qualy/plugin-assessment-basis'

export type PointKind = 'condition' | 'method'

/** as it is sent: everything it goes by from now on, in this order */
export interface SentBasis {
  readonly clauses: readonly string[]
  /** the charters whoever the question is shown to may look at the whole of */
  readonly open: readonly string[]
  readonly dictionaries: readonly { readonly id: string; readonly editionId: string }[]
  readonly points: readonly {
    /** one the question has or had, whatever it says now */
    readonly id?: string | undefined
    readonly kind: PointKind
    readonly text: string
  }[]
}

/** as a version keeps it: with what everything was called then */
export interface KeptBasis {
  readonly clauses: readonly {
    readonly id: string
    readonly key: string
    readonly label: string
    readonly path: string
    readonly seat: number | null
    readonly origin: 'file' | 'drafted' | 'written'
    readonly topic: string
    readonly charterId: string
    readonly charter: string
    readonly edition: { readonly number: number; readonly label: string | null }
    readonly open: boolean
  }[]
  readonly dictionaries: readonly {
    readonly id: string
    readonly name: string
    readonly editionId: string
    readonly edition: { readonly number: number; readonly label: string | null }
    readonly rows: number
  }[]
  readonly points: readonly {
    readonly id: string
    readonly kind: PointKind
    readonly text: string
  }[]
}

/** as it is sent for a question to go by the same; what it has points for is noted anew */
export const sentAgain = ({ clauses, dictionaries, points }: KeptBasis): SentBasis => ({
  clauses: clauses.map(({ id }) => id),
  open: [...new Set(clauses.flatMap(({ open, charterId }) => (open ? [charterId] : [])))],
  dictionaries: dictionaries.map(({ id, editionId }) => ({ id, editionId })),
  points: points.map(({ kind, text }) => ({ kind, text })),
})

export const CLAUSES_MOST = 40
export const DICTIONARIES_MOST = 10
export const POINTS_MOST = 60
export const POINT_LENGTH_MOST = 1000
