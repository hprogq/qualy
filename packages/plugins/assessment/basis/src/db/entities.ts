import { reviewPointKeys, ReviewPoint, ReviewPointVersion } from './points.ts'

export { ReviewPoint, ReviewPointVersion } from './points.ts'

export const entities = [ReviewPoint, ReviewPointVersion] as const

export const compositeForeignKeys = [...reviewPointKeys]
