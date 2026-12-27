import { sql, type RawBuilder } from 'kysely'

/** whether any parameter of a jsonb column of them is called this, by either of its names */
export const namesParameter = (parameters: RawBuilder<unknown>, like: string) =>
  sql<boolean>`exists (
    select 1
      from jsonb_each(${parameters} -> 'properties') as parameter (name, said)
     where parameter.name ilike ${like} or parameter.said ->> 'title' ilike ${like}
  )`
