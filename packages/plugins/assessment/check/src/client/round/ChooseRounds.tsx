import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@qualy/ui/dialog'
import { FolioRise } from '@qualy/ui/folio'
import { OutlineForm, Waits } from '@qualy/ui/outline'
import { SearchField } from '@qualy/ui/search-field'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { useSettled } from '@qualy/ui/use-settled'
import {
  LoadFailure,
  numberedPages,
  useApi,
  useApiQuery,
  useLoadFailure,
  useRunApi,
} from '@qualy/web-runtime'
import { useInfiniteQuery } from '@qualy/web-runtime/query'
import { checkApi, type Round } from '../api.ts'
import * as m from '#messages'

// Which other rounds the claims of this one are held against. Offered are
// the ones people of this round are in as well, the most of them first: with
// any other there is nothing to be held against.

const styles = stylex.create({
  panel: { height: 'min(460px, 82dvh)' },
  list: { display: 'flex', flexDirection: 'column' },
  line: {
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr) auto',
    minHeight: { default: 44, [breakpoints.phone]: 54 },
    alignItems: 'center',
    columnGap: 11,
    borderBlockEndWidth: { default: 1, ':last-of-type': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    cursor: 'pointer',
  },
  name: { paddingBlock: 9, overflowWrap: 'anywhere' },
  people: { fontSize: 13, whiteSpace: 'nowrap', color: tokens.mutedForeground },
  none: {
    margin: 0,
    paddingBlock: 36,
    textAlign: 'center',
    color: tokens.mutedForeground,
  },
  more: { alignSelf: 'center', marginBlockStart: 10 },
  risen: { display: 'grid', gap: 14 },
  says: { margin: 0, color: tokens.surfaceMutedForeground },
  wide: { width: '100%', height: 46, fontSize: 15 },
})

function useFound(batchId: string, words: string) {
  const search = useSettled(words.trim(), 250)
  const run = useRunApi()
  const { assessmentCheck } = useApi(checkApi)
  const query = useApiQuery(checkApi).assessmentCheck
  const asked = { params: { batchId }, query: search === '' ? {} : { search } }
  return {
    search,
    read: useInfiniteQuery({
      queryKey: [...query.listCheckRounds.key(asked), 'pages'],
      queryFn: ({ pageParam }) =>
        run(
          assessmentCheck.listCheckRounds({
            ...asked,
            query: { ...asked.query, page: String(pageParam) },
          }),
        ),
      ...numberedPages,
      placeholderData: (before) => before,
    }),
  }
}

function Rounds({
  batchId,
  words,
  chosen,
  onTurn,
}: {
  readonly batchId: string
  readonly words: string
  readonly chosen: ReadonlySet<string>
  readonly onTurn: (id: string, on: boolean) => void
}) {
  const { read, search } = useFound(batchId, words)
  const failure = useLoadFailure()
  if (read.data === undefined) {
    return read.isError ? (
      <LoadFailure
        size="section"
        failure={failure.of(read.error)}
        onRetry={() => void read.refetch()}
        retrying={read.isFetching}
      />
    ) : (
      <Waits label={m.rounds_title()}>
        <OutlineForm rows={3} />
      </Waits>
    )
  }
  const rounds = read.data.pages.flatMap(({ items }) => items)
  if (rounds.length === 0) {
    return (
      <p {...stylex.props(styles.none)}>{search === '' ? m.rounds_none() : m.rounds_noMatch()}</p>
    )
  }
  return (
    <div {...stylex.props(styles.list)}>
      {rounds.map(({ id, name, people }: Round) => (
        <label key={id} data-round={id} {...stylex.props(styles.line)}>
          <Checkbox checked={chosen.has(id)} onCheckedChange={(on) => onTurn(id, on)} />
          <span {...stylex.props(styles.name)}>{name}</span>
          <span {...stylex.props(styles.people)}>{m.rounds_people({ count: people })}</span>
        </label>
      ))}
      {read.hasNextPage && (
        <Button
          variant="outline"
          size="sm"
          disabled={read.isFetchingNextPage}
          onClick={() => void read.fetchNextPage()}
          className={stylex.props(styles.more).className}
        >
          {m.rounds_more()}
        </Button>
      )}
    </div>
  )
}

/** the window itself; what is chosen in it counts once it is taken, and is forgotten with it */
export function ChooseRounds({
  batchId,
  open,
  first,
  saving,
  onClose,
  onChoose,
}: {
  readonly batchId: string
  readonly open: boolean
  /** the ones chosen now */
  readonly first: readonly string[]
  readonly saving: boolean
  readonly onClose: () => void
  readonly onChoose: (batchIds: readonly string[]) => void
}) {
  const hand = useIsBelow(768)
  const [words, setWords] = useState('')
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(first))
  // every opening begins with what stands
  const [was, setWas] = useState(open)
  if (was !== open) {
    setWas(open)
    if (open) {
      setWords('')
      setChosen(new Set(first))
    }
  }
  const find = (
    <SearchField
      aria-label={m.rounds_find()}
      placeholder={m.rounds_find()}
      input={{
        value: words,
        onChange: ({ currentTarget }) => setWords(currentTarget.value),
      }}
    />
  )
  const rounds = (
    <Rounds
      batchId={batchId}
      words={words}
      chosen={chosen}
      onTurn={(id, on) =>
        setChosen((before) => {
          const next = new Set(before)
          if (on) next.add(id)
          else next.delete(id)
          return next
        })
      }
    />
  )
  const done = (
    <Button
      disabled={saving}
      onClick={() => onChoose([...chosen])}
      className={hand ? stylex.props(styles.wide).className : undefined}
    >
      {m.action_confirm()}
    </Button>
  )
  if (hand) {
    return (
      <FolioRise open={open} title={m.rounds_title()} tools={find} onClose={onClose} foot={done}>
        <div {...stylex.props(styles.risen)}>
          <p {...stylex.props(styles.says)}>{m.rounds_says()}</p>
          {open && rounds}
        </div>
      </FolioRise>
    )
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size={520} xstyle={styles.panel}>
        <DialogHeader>
          <DialogTitle>{m.rounds_title()}</DialogTitle>
          <DialogDescription>{m.rounds_says()}</DialogDescription>
        </DialogHeader>
        {find}
        <DialogBody>{rounds}</DialogBody>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={onClose}>
            {m.action_cancel()}
          </Button>
          {done}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
