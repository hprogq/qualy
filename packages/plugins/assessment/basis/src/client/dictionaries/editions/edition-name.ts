import type { DictionaryEdition } from '../../api.ts'
import * as m from '#messages'

/** what an edition is called: what whoever published it calls it, and its number where nobody said */
export const editionName = ({
  label,
  state,
  number,
}: Pick<DictionaryEdition, 'label' | 'state' | 'number'>): string =>
  label ?? (state === 'draft' ? m.version_draft() : m.version_name({ number }))
