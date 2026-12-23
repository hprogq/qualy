/**
 * What a parameter and an option of one are called in the language.
 *
 * The library's names are small words joined by single underscores
 * (`FORMULA_NAME`). A field keeps its name and an enum and its members put the
 * words together, `award_level` becoming `AwardLevel`. No two names can come
 * out the same: a capital marks every word's start, a word that opens with a
 * digit has none and keeps its underscore, and what would meet a name the
 * language already has gets one at its end, where no name of the library's has
 * any.
 */

/** the words the language keeps for itself or has put aside, from the compiler's own two tables */
export const RESERVED: ReadonlySet<string> = new Set(
  (
    'as else extern extend fn if let var const match using mut type struct enum extenum trait ' +
    'derive while break continue import return throw raise try catch pub priv proof_assert ' +
    'proof_let readonly true false test loop for in impl with guard async is suberror and letrec ' +
    'enumview noraise defer errdefer lexmatch lexscan where declare nobreak nocancel ' +
    'module move ref static super unsafe use await dyn abstract do final macro override typeof ' +
    'virtual yield local method alias assert package recur isnot define downcast inherit member ' +
    'namespace upcast void lazy include mixin protected sealed constructor atomic volatile ' +
    'anyframe anytype asm comptime export opaque orelse resume threadlocal unreachable dynclass ' +
    'dynobj dynrec finally noasync assume'
  ).split(' '),
)

const joined = (name: string): string =>
  name
    .split('_')
    .map((word) => (/^\d/.test(word) ? `_${word}` : `${word[0]!.toUpperCase()}${word.slice(1)}`))
    .join('')

/** a field of `Input`, or a value of its own */
export const fieldName = (parameter: string): string =>
  RESERVED.has(parameter) ? `${parameter}_` : parameter

/** the way back: only an escaped name ends with an underscore */
export const parameterOf = (field: string): string => field.replace(/_$/, '')

/** the enum of a choice, clear of the types a formula already knows */
export const typeName = (parameter: string, known: ReadonlySet<string>): string => {
  const name = joined(parameter)
  return known.has(name) ? `${name}_` : name
}

/** an option as a member of its enum */
export const memberName = (option: string): string => joined(option)
