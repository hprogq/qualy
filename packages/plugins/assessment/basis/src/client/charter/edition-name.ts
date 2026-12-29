import type { Edition } from '../api.ts'
import * as m from '#messages'

/** what an edition is called: what whoever published it calls it, and its number where nobody said */
export const editionName = ({
  label,
  state,
  number,
}: Pick<Edition, 'label' | 'state' | 'number'>): string =>
  label ??
  (state === 'published' || state === 'replaced' ? m.version_name({ number }) : m.version_draft())
