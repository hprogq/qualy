import * as m from '#messages'

/** an edition of something of the library, as every list of them has it */
export interface Listed {
  readonly id: string
  readonly number: number
  readonly label: string | null
  readonly publishedAt: string | null
  readonly publishedBy: string | null
}

/** what an edition is called: what whoever published it calls it, and its number where nobody said */
export const editionName = ({
  label,
  publishedAt,
  number,
}: Pick<Listed, 'label' | 'publishedAt' | 'number'>): string =>
  label ?? (publishedAt === null ? m.version_draft() : m.version_name({ number }))

/** the same for one that went out, as everybody but its keepers knows it */
export const labelled = ({ label, number }: Pick<Listed, 'label' | 'number'>): string =>
  label ?? m.version_name({ number })
