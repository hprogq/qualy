import { ENTRY } from './given.ts'

/** the one function every formula has to have, worth nothing yet */
export const BARE = `${ENTRY} {
  dec("0")
}
`

/**
 * The library's `DEMONSTRATION` the way it is written here. `said` stands
 * beside it as comments, in the language of whoever reads it.
 */
export const demonstrationSource = (said: {
  readonly worth: string
  readonly most: string
}): string => `/// ${said.worth}
fn worth(level : Level) -> Decimal {
  match level {
    National => dec("3")
    Provincial => dec("2")
    Municipal => dec("1")
  }
}

${ENTRY} {
  // ${said.most}
  min(worth(given.level) * whole(given.times), dec("6"))
}
`
