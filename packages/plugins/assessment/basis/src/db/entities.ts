import {
  Charter,
  CharterClause,
  CharterDoubt,
  CharterEdition,
  CharterExchange,
  charterKeys,
  CharterPage,
  CharterPassage,
  CharterPicture,
  CharterShare,
  ItemClause,
} from './charters.ts'
import {
  Dictionary,
  DictionaryEdition,
  DictionaryImport,
  dictionaryKeys,
  DictionaryRow,
  DictionaryShare,
  ItemDictionary,
} from './dictionaries.ts'
import { reviewPointKeys, ReviewPoint, ReviewPointVersion } from './points.ts'

export const entities = [
  ReviewPoint,
  ReviewPointVersion,
  Charter,
  CharterEdition,
  CharterPage,
  CharterPicture,
  CharterDoubt,
  CharterClause,
  CharterShare,
  ItemClause,
  CharterPassage,
  CharterExchange,
  Dictionary,
  DictionaryEdition,
  DictionaryRow,
  DictionaryShare,
  DictionaryImport,
  ItemDictionary,
] as const

export const compositeForeignKeys = [...reviewPointKeys, ...charterKeys, ...dictionaryKeys]
