/**
 * How the language is written, for whoever writes a formula in it and has not
 * seen its library: what an assistant reads before it writes one.
 *
 * `tests/guide.test.ts` compiles what is shown here.
 */

export const GUIDE: string = `A formula is a function that is given the parameters and comes to the score. With a choice \`award_level\` of \`national\` and \`second_best\`, an integer \`times\`, a decimal \`rate\` and a date \`held_on\`:

\`\`\`moonbit
/// What one award is worth.
fn worth(level : AwardLevel) -> Decimal {
  match level {
    National => dec("3")
    SecondBest => dec("1.5")
  }
}

fn score(given : Input) -> Decimal raise Refusal {
  if given.times < 1 {
    refuse("The number of times has to be 1 or more.")
  }
  let counted = min(given.times, 3)
  let full = worth(given.award_level) * whole(counted) * given.rate
  // half of it until the new terms
  let due = if given.held_on < date("2026-09-01") { full / dec("2") } else { full }
  due.round(2)
}
\`\`\`

Define \`fn score(given : Input) -> Decimal raise Refusal\` with exactly these types. The argument may have another name, and a formula that gives it one keeps it. \`Input\` and an enum for every choice are made from the parameters: never declare them, and import nothing.

Names: a parameter keeps its name as a field, \`given.award_level\`. The enum of a choice joins the words of its name, \`AwardLevel\`, and so do its options: \`second_best\` is \`SecondBest\`, written without quotes. A word that begins with a digit keeps its underscore, \`top_3\` being \`Top_3\`. A name the language keeps for itself ends with one, \`given.type_\`.

Values: a decimal is a \`Decimal\`, an integer an \`Int64\`, yes or no a \`Bool\`, a text a \`String\`, a date a \`Date\`.

Decimals are exact. They take \`+ - * /\` and comparisons, only with other decimals: write a number as \`dec("0.6")\`, in quotes, and convert a whole number with \`whole(n)\`. \`Double\` and \`Float\` are not accepted. \`x.round(2)\` rounds halves away from zero, \`x.floor(0)\` down, \`x.ceil(0)\` up; \`x.abs()\` drops the sign. Round after dividing. Dividing by zero stops the formula with an error, so check first.

\`max(a, b)\` and \`min(a, b)\` take two values of one type. Plain numbers such as \`3\` can be compared and combined with integers as they are. Where an \`Int\` is asked for, as an index or a range, use \`given.times.to_int()\`.

Dates: \`date("2026-09-01")\`, comparisons, \`.year()\`, \`.month()\`, \`.day()\` and \`later.days_since(earlier)\`.

\`refuse("...")\` gives no score and shows the reason to whoever filed. It is for values that cannot be right, such as two that contradict each other. A function of your own that may refuse needs \`raise Refusal\` after its result type, and every function states the types of its parameters and its result.

\`let\` names a value and \`let mut\` one that changes. \`if\` and \`match\` have values, and the last expression of a function is its result; \`return\` leaves early. A \`match\` has to cover every option, \`_ =>\` being the rest. Conditions are joined with \`&&\`, \`||\` and \`!\`, with parentheses where the first two meet. Comments begin with \`//\`.

There is nothing that prints, waits, reads a clock or draws a random number.`
