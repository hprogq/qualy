import { describe, expect, it } from 'vitest'
import { Plugin } from '@qualy/plugin-kit'
import { UiSurfaceDeclarations } from '@qualy/plugin-ui-registry/plugin'
import { AUTHENTICATED, peoplePickerView } from '@qualy/ui-contract'
import auth from '../src/index.ts'

// The drawing a screen fills with its own authorized population asks for no
// permission of its own: a screen that proved its list and then found the
// drawing withheld for want of the directory's read permission drew nothing
// at all - a blank column where a round's people should have been.

const slots = Plugin.contributionsOf(auth, UiSurfaceDeclarations).flatMap(
  (surfaces) => surfaces.slots ?? [],
)

describe('the picker a caller fills itself', () => {
  it('is drawn for anyone signed in', () => {
    const declared = slots.filter((slot) => slot.key === peoplePickerView.key)
    expect(declared).toHaveLength(1)
    expect(declared[0]!.visibility).toEqual(AUTHENTICATED)
  })
})
