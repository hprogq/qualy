import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { Table2Icon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { PageLink, useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { LibraryTable } from '@qualy/web-table/library-table'
import { basisApi, type PendingDictionary } from '../../api.ts'
import { glyphOf } from '../../kit/files.ts'
import { PendingHand } from '../../kit/PendingHand.tsx'
import { Pieces } from '../../kit/Pieces.tsx'
import { StateWord } from '../../kit/StateWord.tsx'
import { unreadableWords } from '../../words/reading-words.ts'
import { refusedWords } from '../sheet/use-saving.ts'
import { useBrought } from '../../words/use-brought.ts'
import * as m from '#messages'

const styles = stylex.create({
  keys: { display: 'inline-flex', alignItems: 'center', gap: 2 },
  brought: { color: tokens.surfaceMutedForeground, fontVariantNumeric: 'tabular-nums' },
})

/** what one waits for: what is in it twice, or somebody who publishes it; or how far its file has got */
function State({
  of: { rows, repeated, reading, name },
  whole = false,
}: {
  readonly of: PendingDictionary
  readonly whole?: boolean
}) {
  if (reading !== null) {
    const { state, reason, pagesRead, pagesTotal } = reading
    if (state === 'waiting') return <StateWord whole={whole}>{m.waits()}</StateWord>
    if (state === 'unreadable') {
      return (
        <StateWord whole={whole} tone="bad">
          {reason === 'no-table' ? m.bring_noTable() : unreadableWords(reason, name)}
        </StateWord>
      )
    }
    return (
      <Pieces
        done={pagesRead}
        of={pagesTotal ?? 1}
        words={
          pagesTotal === null
            ? m.state_reading()
            : m.pending_reading({ done: Math.min(pagesRead + 1, pagesTotal), of: pagesTotal })
        }
      />
    )
  }
  if (rows === 0) return <StateWord>{m.pending_blank()}</StateWord>
  return (
    <StateWord tone="due">
      {repeated > 0 ? m.pending_repeated({ count: repeated }) : m.pending_rows({ count: rows })}
    </StateWord>
  )
}

const actOf = ({ rows, repeated }: PendingDictionary): string =>
  rows === 0 ? m.act_fill() : repeated > 0 ? m.act_look() : m.act_lookPublish()

/** what is to be done about a file nothing could be made of */
function FileActs({
  importId,
  reason,
}: {
  readonly importId: string
  readonly reason: string | null
}) {
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const params = { importId }
  const common = {
    onError: (error: unknown) => void toast.error(refusedWords(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.key() }),
  }
  const again = useApiMutation({
    mutationFn: () => assessmentBasis.readDictionaryImportAgain({ params }),
    ...common,
  })
  const drop = useApiMutation({
    mutationFn: () => assessmentBasis.dropDictionaryImport({ params }),
    ...common,
    onSuccess: () => void toast.success(m.done_dropped()),
  })
  const busy = again.isPending || drop.isPending
  return (
    <span {...stylex.props(styles.keys)}>
      {reason?.startsWith('gave-up') && (
        <Button size="xs" variant="outline" disabled={busy} onClick={() => again.mutate()}>
          {m.act_readAgain()}
        </Button>
      )}
      <Button size="xs" variant="ghost" disabled={busy} onClick={() => drop.mutate()}>
        {m.act_drop()}
      </Button>
    </span>
  )
}

function Acts({
  of: one,
  hand = false,
}: {
  readonly of: PendingDictionary
  readonly hand?: boolean
}) {
  if (one.reading !== null) {
    return one.reading.state === 'unreadable' ? (
      <FileActs importId={one.id} reason={one.reading.reason} />
    ) : null
  }
  return hand ? null : (
    <PageLink page="assessment-basis/dictionary" params={{ dictionaryId: one.id }}>
      <Button size="xs" variant="outline">
        {actOf(one)}
      </Button>
    </PageLink>
  )
}

/** the dictionaries nobody has published yet, a line to each */
export function PendingDictionaryTable({
  pending,
  oldest,
  onTurn,
  onOpen,
}: {
  /** missing for as long as they are on their way */
  readonly pending: readonly PendingDictionary[] | undefined
  readonly oldest: boolean
  readonly onTurn: () => void
  readonly onOpen: (id: string) => void
}) {
  const brought = useBrought()
  return (
    <LibraryTable
      whole
      name={m.charter_name()}
      testId={{ table: 'pending-dictionaries', row: 'pending-dictionary' }}
      rows={pending?.map((one) => ({
        ...one,
        description: null,
        glyph: one.reading === null ? Table2Icon : glyphOf(one.name),
        still: one.reading !== null,
      }))}
      onOpen={onOpen}
      columns={[
        {
          key: 'unit',
          name: m.charter_unit(),
          width: 138,
          yields: 'first',
          cell: ({ unit }) => unit.name,
          said: ({ unit }) => unit.name,
        },
        { key: 'state', name: m.charter_state(), width: 232, cell: (one) => <State of={one} /> },
        {
          key: 'brought',
          name: m.pending_brought(),
          width: 108,
          yields: 'sooner',
          order: {
            way: oldest ? 'ascending' : 'descending',
            label: oldest ? m.order_newest() : m.order_oldest(),
            onTurn,
          },
          cell: ({ broughtAt }) => (
            <span {...stylex.props(styles.brought)}>{brought(broughtAt)}</span>
          ),
        },
        {
          key: 'acts',
          name: '',
          width: 194,
          ends: true,
          cell: (one) => <Acts of={one} />,
        },
      ]}
    />
  )
}

/** the same in the hand */
export function PendingDictionaryLines({
  pending,
}: {
  readonly pending: readonly PendingDictionary[]
}) {
  const brought = useBrought()
  return (
    <ul data-testid="pending-dictionaries">
      {pending.map((one) => (
        <PendingHand
          key={one.id}
          testId="pending-dictionary"
          name={one.name}
          state={<State whole of={one} />}
          brought={brought(one.broughtAt)}
          acts={<Acts hand of={one} />}
          link={
            one.reading === null
              ? { page: 'assessment-basis/dictionary', params: { dictionaryId: one.id } }
              : undefined
          }
        />
      ))}
    </ul>
  )
}
