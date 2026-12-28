import {
  Charter,
  CharterClause,
  CharterDoubt,
  CharterEdition,
  CharterExchange,
  charterKeys,
  CharterPage,
  CharterPassage,
  CharterShare,
  ItemClause,
} from './charters.ts'
import { reviewPointKeys, ReviewPoint, ReviewPointVersion } from './points.ts'

export const entities = [
  ReviewPoint,
  ReviewPointVersion,
  Charter,
  CharterEdition,
  CharterPage,
  CharterDoubt,
  CharterClause,
  CharterShare,
  ItemClause,
  CharterPassage,
  CharterExchange,
] as const

export const compositeForeignKeys = [...reviewPointKeys, ...charterKeys]
