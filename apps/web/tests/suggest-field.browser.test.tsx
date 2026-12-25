import { type ReactNode, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render as draw } from 'vitest-browser-react'
import { UiProvider } from '@qualy/ui/provider'
import { SuggestField, type SuggestionGroup } from '@qualy/ui/suggest-field'
import '../src/app.css'

// The field that is searched in and answers with what the words may mean:
// the list is there once there is an answer, Enter takes the line it stands
// on, and nothing typed is ever lost to it.

const render = (field: ReactNode) => draw(<UiProvider scheme="light">{field}</UiProvider>)

const answers = (words: string): readonly SuggestionGroup[] =>
  words === ''
    ? []
    : [
        { id: 'words', items: [{ value: 'words', content: `Containing “${words}”` }] },
        {
          id: 'people',
          name: 'People',
          items: ['Ann', 'Annie'].map((name) => ({ value: name, content: name })),
        },
      ]

function Field({
  onPick,
  onDropLast,
  delay = 0,
  likely,
  tags,
}: {
  onPick: (value: string) => void
  onDropLast?: () => void
  delay?: number
  likely?: string
  tags?: string
}) {
  const [words, setWords] = useState('')
  const [groups, setGroups] = useState<readonly SuggestionGroup[]>([])
  return (
    <SuggestField
      aria-label="Find"
      placeholder="Name or number"
      input={{
        value: words,
        onChange: (event) => {
          const next = event.currentTarget.value
          setWords(next)
          setTimeout(() => setGroups(answers(next)), delay)
        },
      }}
      groups={groups}
      note="Two people in all"
      {...(likely === undefined ? {} : { likely })}
      {...(tags === undefined ? {} : { tags: <span>{tags}</span> })}
      onPick={onPick}
      onDropLast={onDropLast}
    />
  )
}

const field = () => page.getByRole('combobox', { name: 'Find' })
const lines = () => page.getByRole('option')

describe('a field that suggests', () => {
  it('opens once there is an answer, though that comes after the words', async () => {
    await render(<Field onPick={() => {}} delay={150} />)
    await field().fill('An')
    expect(lines().elements()).toHaveLength(0)
    await expect.poll(() => lines().elements().length).toBe(3)
    await expect.element(field()).toHaveAttribute('aria-expanded', 'true')
    await expect.element(page.getByText('Two people in all')).toBeVisible()
  })

  it('takes the likely line at Enter, and the first where none is', async () => {
    const onPick = vi.fn()
    await render(<Field onPick={onPick} likely="Ann" />)
    await field().fill('Ann')
    await expect.poll(() => lines().elements().length).toBe(3)
    await userEvent.keyboard('{Enter}')
    expect(onPick.mock.calls).toEqual([['Ann']])
    // it is put away, and typing on brings it back
    await expect.poll(() => lines().elements().length).toBe(0)
    await field().fill('Anni')
    await expect.poll(() => lines().elements().length).toBe(3)
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(onPick.mock.calls.at(-1)).toEqual(['Annie'])
  })

  it('is put away by Escape and by leaving, with the words left as they are', async () => {
    await render(<Field onPick={() => {}} />)
    await field().fill('Ann')
    await expect.poll(() => lines().elements().length).toBe(3)
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => lines().elements().length).toBe(0)
    await expect.element(field()).toHaveValue('Ann')
    await field().click()
    await expect.poll(() => lines().elements().length).toBe(3)
    ;(field().element() as HTMLElement).blur()
    await expect.poll(() => lines().elements().length).toBe(0)
  })

  it('gives the last tag back to a backspace in an empty field, and only there', async () => {
    const onDropLast = vi.fn()
    await render(<Field onPick={() => {}} onDropLast={onDropLast} tags="Ann" />)
    await expect.element(page.getByText('Ann')).toBeVisible()
    await field().fill('x')
    await userEvent.keyboard('{Backspace}')
    expect(onDropLast).not.toHaveBeenCalled()
    await expect.element(field()).toHaveValue('')
    await userEvent.keyboard('{Backspace}')
    expect(onDropLast).toHaveBeenCalledTimes(1)
  })

  it('is one field to press on, whatever stands in it', async () => {
    await render(<Field onPick={() => {}} tags="Ann" />)
    await page.getByText('Ann').click()
    await expect.element(field()).toHaveFocus()
  })
})
