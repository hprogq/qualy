import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { LockIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LibraryTable } from '@qualy/web-table/library-table'
import { glyphOf } from '../kit/files.ts'
import type { PendingCharter } from '../api.ts'
import { isUnread } from '../charter/standing.ts'
import { PendingHand } from '../kit/PendingHand.tsx'
import { useBrought } from '../words/use-brought.ts'
import { PendingActs, PendingState, UploadActs, UploadState } from './PendingParts.tsx'
import type { Uploads } from './use-uploads.ts'
import * as m from '#messages'

const styles = stylex.create({
  brought: { color: tokens.surfaceMutedForeground, fontVariantNumeric: 'tabular-nums' },
})

interface Row {
  readonly id: string
  readonly name: string
  readonly file: string
  readonly locked: boolean
  readonly unit: string
  /** null while it is on its way from this browser */
  readonly broughtAt: string | null
  readonly state: (whole: boolean) => ReactNode
  readonly acts: (hand: boolean) => ReactNode
}

/** the files that are being sent from here, and after them those that are there */
const rowsOf = (
  pending: readonly PendingCharter[],
  uploads: Uploads,
  sending: boolean,
): readonly Row[] => [
  ...(sending ? uploads.files : []).map((file): Row => ({
    id: `upload-${String(file.id)}`,
    name: file.name,
    file: file.name,
    locked: false,
    unit: file.unit.name,
    broughtAt: null,
    state: () => <UploadState file={file} />,
    acts: () => <UploadActs file={file} uploads={uploads} />,
  })),
  ...pending.map((one): Row => ({
    id: one.charterId,
    // nobody has read yet what it is called
    name: isUnread(one) ? one.fileName : one.title,
    file: one.fileName,
    locked: one.state === 'locked',
    unit: one.unit.name,
    broughtAt: one.broughtAt,
    state: (whole) => <PendingState one={one} whole={whole} />,
    acts: (hand) => <PendingActs one={one} uploads={uploads} hand={hand} />,
  })),
]

interface PendingProps {
  /** missing for as long as they are on their way */
  readonly pending: readonly PendingCharter[] | undefined
  readonly uploads: Uploads
  /** those that are being sent stand on top, where the newest do */
  readonly sending: boolean
}

/** what was brought in and nobody has published, a line to each */
export function PendingTable({
  pending,
  uploads,
  sending,
  oldest,
  onTurn,
  onOpen,
}: PendingProps & {
  readonly oldest: boolean
  readonly onTurn: () => void
  readonly onOpen: (id: string) => void
}) {
  const brought = useBrought()
  return (
    <LibraryTable
      whole
      name={m.charter_name()}
      testId={{ table: 'pending-charters', row: 'pending-charter' }}
      rows={
        pending &&
        rowsOf(pending, uploads, sending).map((row) => ({
          ...row,
          description: null,
          glyph: row.locked ? LockIcon : glyphOf(row.file),
          still: row.broughtAt === null,
        }))
      }
      onOpen={onOpen}
      columns={[
        {
          key: 'unit',
          name: m.charter_unit(),
          width: 138,
          yields: 'first',
          cell: ({ unit }) => unit,
          said: ({ unit }) => unit,
        },
        { key: 'state', name: m.charter_state(), width: 232, cell: ({ state }) => state(false) },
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
          cell: ({ broughtAt }) =>
            broughtAt === null ? null : (
              <span {...stylex.props(styles.brought)}>{brought(broughtAt)}</span>
            ),
        },
        { key: 'acts', name: '', width: 194, ends: true, cell: ({ acts }) => acts(false) },
      ]}
    />
  )
}

/** the same in the hand */
export function PendingLines({ pending = [], uploads, sending }: PendingProps) {
  const brought = useBrought()
  return (
    <ul data-testid="pending-charters">
      {rowsOf(pending, uploads, sending).map(({ id, name, broughtAt, state, acts }) => (
        <PendingHand
          key={id}
          testId="pending-charter"
          name={name}
          state={state(true)}
          brought={broughtAt === null ? null : brought(broughtAt)}
          acts={acts(true)}
          link={
            broughtAt === null
              ? undefined
              : { page: 'assessment-basis/charter', params: { charterId: id } }
          }
        />
      ))}
    </ul>
  )
}
