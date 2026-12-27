import * as stylex from '@stylexjs/stylex'
import { SearchIcon, XIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { SearchField } from '@qualy/ui/search-field'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { useFind } from '@qualy/web-table/use-find'
import type { TableMoves } from '@qualy/web-table/use-place'
import { actTitle } from './act-words.ts'
import type { OfficeGo } from './use-office-go.ts'
import type { Office } from './use-office.ts'
import * as m from '#messages'

// The field that finds a record by whose it is or by anything that is in it.
// Where the list holds only what one act recorded, that act stands in the
// field as a tag, to be taken out again.

const styles = stylex.create({
  field: { width: { default: 312, [breakpoints.phone]: '100%' } },
  glyph: { width: 15, height: 15 },
  tag: {
    display: 'inline-flex',
    maxWidth: '70%',
    height: { default: 26, [breakpoints.phone]: 32 },
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    paddingInlineStart: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    whiteSpace: 'nowrap',
    backgroundColor: tokens.surfaceInset,
  },
  name: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 500 },
  more: {
    flexShrink: 0,
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  drop: {
    display: 'grid',
    width: { default: 24, [breakpoints.phone]: 32 },
    height: { default: 24, [breakpoints.phone]: 30 },
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 6,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  cross: { width: 12, height: 12 },
})

function ActTag({ work, onDrop }: { work: Office; onDrop: () => void }) {
  const query = useApiQuery(assessmentApi)
  const when = useWhen()
  const actId = work.place.act?.split(':')[1] ?? ''
  const act = useQuery(
    query.assessment.getOfficeAct.queryOptions({ params: { batchId: work.batch.id, actId } }),
  ).data
  return (
    <span data-testid="only-act" title={act?.filename ?? undefined} {...stylex.props(styles.tag)}>
      <span {...stylex.props(styles.name)}>
        {act === undefined ? m.office_oneAct() : (act.filename ?? actTitle(act))}
      </span>
      {act !== undefined && (
        <span {...stylex.props(styles.more)}>{when.moment(Date.parse(act.at))}</span>
      )}
      <button
        type="button"
        aria-label={m.office_dropAct()}
        onClick={onDrop}
        {...stylex.props(styles.drop)}
      >
        <XIcon aria-hidden {...stylex.props(styles.cross)} />
      </button>
    </span>
  )
}

export function OfficeSeek({ work, go, moves }: { work: Office; go: OfficeGo; moves: TableMoves }) {
  const { place } = work
  const number = useTerm(authTerms.businessNumber)
  const find = useFind(place.table.search, (search) => moves.go({ search }))
  // what is looked through is what the list is of
  const label = (
    place.view === 'acts'
      ? m.office_seekActs
      : place.tab === 'open'
        ? m.office_seekOpen
        : place.tab === 'revoked'
          ? m.office_seekRevoked
          : m.office_seek
  )({ number })
  const only = place.view === 'records' && place.tab === 'records' && place.act !== null
  const drop = () => go.update({ act: '', page: '' }, { history: 'replace' })
  return (
    <SearchField
      aria-label={label}
      placeholder={only ? '' : label}
      lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
      input={find}
      {...(only ? { tags: <ActTag work={work} onDrop={drop} />, onDropLast: drop } : {})}
      xstyle={styles.field}
    />
  )
}
