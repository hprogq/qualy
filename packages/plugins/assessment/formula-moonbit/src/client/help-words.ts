/**
 * What the language server says of what formulas are given, in the reader's
 * language.
 *
 * It quotes the comments in `moonbit/formula`, which are in the language of
 * the source they are in. Those are known here word for word, whatever lines
 * they come in; `tests/help-words.test.ts` holds the two together. What an
 * author says of parameters is passed on as it is, being theirs.
 */

import * as m from '#messages'

export const HELP: Readonly<Record<string, typeof m.help_decimal>> = {
  'An exact number. Nothing is lost by adding, subtracting, multiplying or dividing; only `round`, `floor` and `ceil` drop places, as many as they are told to.':
    m.help_decimal,
  'A number, written out: `dec("0.6")`.': m.help_dec,
  'The kinds of whole number `whole` takes.': m.help_wholeKinds,
  'A whole number as an exact one, to compute with: `whole(given.times)`.': m.help_whole,
  'Dividing by zero stops the formula with an error, so look first whether it can be zero.':
    m.help_divide,
  'The number without its sign.': m.help_abs,
  'Rounded to so many places, a half away from zero: `x.round(2)`.': m.help_round,
  'Rounded down to so many places: `x.floor(0)` leaves the whole part.': m.help_floor,
  'Rounded up to so many places: `x.ceil(0)` counts a part as a whole one.': m.help_ceil,
  'A day. Two of them can be compared: the later one is the greater one.': m.help_day,
  'A day, written out: `date("2026-09-01")`.': m.help_date,
  'The year of this day.': m.help_year,
  'The month of this day, from 1 to 12.': m.help_month,
  'The day of the month, from 1 to 31.': m.help_dayOfMonth,
  'How many days there are from `earlier` to this day; below zero when this day is the earlier one.':
    m.help_daysSince,
  'The greater of two.': m.help_max,
  'The smaller of two.': m.help_min,
  'A formula refusing to give a score, and why.': m.help_refusal,
  'Gives no score and says why, in words for whoever filed: `refuse("...")`.': m.help_refuse,
}

const KNOWN = new RegExp(
  Object.keys(HELP)
    .map((words) => words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll(' ', '\\s+'))
    .join('|'),
  'g',
)

export const helpWords = (markdown: string): string =>
  markdown.replace(KNOWN, (found) => HELP[found.replace(/\s+/g, ' ')]!())
