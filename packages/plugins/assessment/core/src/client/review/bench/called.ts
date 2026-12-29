import { titleOf } from '../../claims/words.ts'
import type { ReviewDto } from '../dto.ts'

/** what whoever filed the claim called it; null where they called it nothing */
export const calledOf = ({ name, itemTitle }: ReviewDto): string | null =>
  name.length === 0 ? null : titleOf(name, itemTitle)
