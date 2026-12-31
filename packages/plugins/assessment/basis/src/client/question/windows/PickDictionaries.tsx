import { useState } from 'react'
import { ChooseWindow } from '@qualy/ui/choose-window'
import { HandWaits } from '@qualy/ui/folio'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { Marked } from '@qualy/web-table/marked'
import { Seek } from '@qualy/web-table/seek'
import { DICTIONARIES_MOST } from '../../../question/words.ts'
import { useDescribed } from '../use-described.ts'
import { type BoundDictionary, useRoundDictionaries } from '../use-dictionaries.ts'
import { RowsPane } from './RowsPane.tsx'
import * as m from '#messages'

// The dictionaries a question is to be looked up in, out of all the round may
// refer to: ticked in the list, and read beside it before they are.

export function PickDictionaries({
  open,
  batchId,
  held,
  onTake,
  onClose,
}: {
  /** false while it goes away */
  open: boolean
  batchId: string
  /** the ones it is looked up in now */
  held: readonly BoundDictionary[]
  onTake: (dictionaries: readonly BoundDictionary[]) => void
  onClose: () => void
}) {
  const { data, isError, error, refetch, isFetching } = useRoundDictionaries(batchId, true)
  const failure = useLoadFailure()
  const described = useDescribed(batchId)
  const [find, setFind] = useState('')
  const [looked, setLooked] = useState<string | null>(null)
  const [chosen, setChosen] = useState<readonly string[]>(() => held.map(({ id }) => id))
  const sought = find.trim().toLowerCase()
  // one that is out of use by now is still gone by, and can be let go of
  const all = [
    ...held.filter(
      ({ id }) => data !== undefined && !data.dictionaries.some((one) => one.id === id),
    ),
    ...(data?.dictionaries ?? []),
  ]
  const shown = all.filter(({ name, unit }) => `${name} ${unit}`.toLowerCase().includes(sought))
  const at =
    shown.find(({ id }) => id === looked) ?? shown.find(({ id }) => id === held[0]?.id) ?? shown[0]
  const heldAt = (id: string) => held.find((one) => one.id === id)
  const same = chosen.length === held.length && chosen.every((id) => heldAt(id) !== undefined)
  const full = chosen.length >= DICTIONARIES_MOST
  return (
    <ChooseWindow
      open={open}
      testId="pick-dictionaries"
      title={m.lists_title()}
      seek={<Seek whole label={m.lists_seek()} sought={find} onSeek={setFind} />}
      label={m.basis_dictionaries()}
      lines={shown.map(({ id, name, unit, rows }) => {
        const on = chosen.includes(id)
        return {
          key: id,
          name: <Marked text={name} sought={find.trim()} />,
          says: m.lists_from({ unit, count: rows }),
          tick: {
            label: m.lists_take({ name }),
            on,
            disabled: !on && full,
            onTurn: () => setChosen(on ? chosen.filter((one) => one !== id) : [...chosen, id]),
          },
        }
      })}
      at={at?.id ?? null}
      onLook={setLooked}
      none={
        data === undefined ? (
          isError ? (
            <LoadFailure
              size="section"
              failure={failure.of(error)}
              onRetry={() => void refetch()}
              retrying={isFetching}
            />
          ) : (
            <HandWaits rows={4} end={false} />
          )
        ) : all.length === 0 ? (
          m.lists_none()
        ) : (
          m.lists_noMatch()
        )
      }
      detail={at?.name ?? m.basis_dictionaries()}
      bare
      foot={{
        says: (full ? m.lists_full : m.lists_says)({ count: chosen.length }),
        ready: false,
        key: m.pick_go(),
        disabled: same || described.asking,
        onAct: () =>
          described.dictionaries(
            // the edition it goes by is gone on by until somebody takes the later one
            chosen.map((id) => ({ id, editionId: heldAt(id)?.editionId })),
            (dictionaries) => {
              onTake(dictionaries)
              onClose()
            },
          ),
      }}
      onClose={onClose}
    >
      {at !== undefined && (
        <RowsPane key={at.id} batchId={batchId} dictionary={heldAt(at.id) ?? at} />
      )}
    </ChooseWindow>
  )
}
