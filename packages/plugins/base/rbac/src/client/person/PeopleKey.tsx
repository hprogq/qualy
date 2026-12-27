'use client'
import { useState } from 'react'
import type { PeopleActsContext } from '@qualy/ui-contract'
import { PickedKey } from '@qualy/web-table/list-foot'
import { GivePeople } from './GivePeople.tsx'
import * as m from '#messages'

/** gives a role to the people who are taken together in the list */
export default function PeopleKey({ context: { people, onDone } }: { context: PeopleActsContext }) {
  const [giving, setGiving] = useState(false)
  return (
    <>
      <PickedKey
        name={m.person_give()}
        {...(people.length === 0 ? { many: 0 } : {})}
        onPress={() => setGiving(true)}
      />
      {giving && (
        <GivePeople
          open
          people={people}
          onDone={() => {
            onDone()
            return Promise.resolve()
          }}
          onClose={() => setGiving(false)}
        />
      )}
    </>
  )
}
