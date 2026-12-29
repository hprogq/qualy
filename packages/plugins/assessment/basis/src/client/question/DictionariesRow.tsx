import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Table2Icon, XIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { HandWaits, ToldNote } from '@qualy/ui/folio'
import { Words } from '@qualy/ui/outline'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { Seek } from '@qualy/web-table/seek'
import { labelled } from '../kit/edition-name.ts'
import type { Given } from './given.ts'
import { rowStyles } from './row-styles.ts'
import {
  DICTIONARIES_MOST,
  useBoundDictionaries,
  useDictionaryBinding,
  useRoundDictionaries,
} from './use-dictionaries.ts'
import * as m from '#messages'

const styles = stylex.create({
  pop: { gap: 0, padding: '14px 0 10px' },
  head: { margin: 0, padding: '0 16px 10px', fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  seek: { padding: '0 16px 8px' },
  list: { maxHeight: 300, overflowY: 'auto', overscrollBehavior: 'contain' },
  choice: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    gap: 11,
    paddingInline: 16,
    fontSize: 14,
    lineHeight: '20px',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    cursor: 'pointer',
  },
  unit: {
    maxWidth: '55%',
    flexShrink: 0,
    marginInlineStart: 'auto',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  none: { margin: 0, padding: '10px 16px', fontSize: 13, color: tokens.mutedForeground },
  foot: { display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '10px 16px 4px' },
  acts: { display: 'flex', flexShrink: 0, gap: 6, marginBlock: -5 },
})

/** the dictionaries the round may refer to, some of them ticked */
function Choosing({
  batchId,
  held,
  busy,
  onPut,
  onClose,
}: {
  readonly batchId: string
  readonly held: readonly string[]
  readonly busy: boolean
  readonly onPut: (ids: readonly string[]) => void
  readonly onClose: () => void
}) {
  const { data, isError, error, refetch, isFetching } = useRoundDictionaries(batchId, true)
  const failure = useLoadFailure()
  const [sought, setSought] = useState('')
  const [chosen, setChosen] = useState<readonly string[]>(held)
  const shown = (data?.dictionaries ?? []).filter(({ name }) =>
    name.toLowerCase().includes(sought.trim().toLowerCase()),
  )
  const same = chosen.length === held.length && chosen.every((id) => held.includes(id))
  return (
    <>
      <h3 {...stylex.props(styles.head)}>{m.lists_title()}</h3>
      <div {...stylex.props(styles.seek)}>
        <Seek whole label={m.lists_search()} sought={sought} onSeek={setSought} />
      </div>
      <div {...stylex.props(styles.list)}>
        {data === undefined ? (
          isError ? (
            <LoadFailure
              size="section"
              failure={failure.of(error)}
              onRetry={() => void refetch()}
              retrying={isFetching}
            />
          ) : (
            <HandWaits rows={3} end={false} />
          )
        ) : shown.length === 0 ? (
          <p {...stylex.props(styles.none)}>
            {data.dictionaries.length === 0 ? m.lists_none() : m.lists_noMatch()}
          </p>
        ) : (
          shown.map(({ id, name, unit, rows }) => {
            const on = chosen.includes(id)
            return (
              <label key={id} data-testid="pick-dictionary" {...stylex.props(styles.choice)}>
                <Checkbox
                  checked={on}
                  disabled={!on && chosen.length >= DICTIONARIES_MOST}
                  onCheckedChange={() =>
                    setChosen(on ? chosen.filter((one) => one !== id) : [...chosen, id])
                  }
                />
                <span title={name} {...stylex.props(rowStyles.cut)}>
                  {name}
                </span>
                <span {...stylex.props(styles.unit)}>{m.lists_from({ unit, count: rows })}</span>
              </label>
            )
          })
        )}
      </div>
      <div {...stylex.props(styles.foot)}>
        <Button variant="outline" size="sm" onClick={onClose}>
          {m.common_cancel()}
        </Button>
        <Button size="sm" disabled={same || busy} onClick={() => onPut(chosen)}>
          {m.lists_go({ count: chosen.length })}
        </Button>
      </div>
    </>
  )
}

/** the dictionaries names on claims of a question are looked up in */
export function DictionariesRow({ batchId, item, editable }: Given) {
  const { list, isError, error, refetch, isFetching } = useBoundDictionaries(batchId, item.id)
  const failure = useLoadFailure()
  const { bind, follow } = useDictionaryBinding(batchId, item.id)
  const [choosing, setChoosing] = useState(false)
  if (list === undefined) {
    return isError ? (
      <LoadFailure
        size="section"
        failure={failure.of(error)}
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    ) : (
      <Words w={140} />
    )
  }
  const { dictionaries, token } = list
  const ids = dictionaries.map(({ id }) => id)
  return (
    <>
      {editable &&
        dictionaries.map(
          ({ id, name, later }) =>
            later !== null && (
              <div key={id} {...stylex.props(rowStyles.note)}>
                <ToldNote
                  due
                  act={
                    <span {...stylex.props(styles.acts)}>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={follow.isPending}
                        onClick={() => follow.mutate({ follow: [], keep: [id] })}
                      >
                        {m.lists_keep()}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={follow.isPending}
                        onClick={() => follow.mutate({ follow: [id], keep: [] })}
                      >
                        {m.lists_follow()}
                      </Button>
                    </span>
                  }
                >
                  {m.lists_later({
                    name,
                    edition: labelled(later),
                    added: later.added,
                    changed: later.changed,
                    removed: later.removed,
                  })}
                </ToldNote>
              </div>
            ),
        )}
      {dictionaries.length > 0 && (
        <ul {...stylex.props(rowStyles.list)}>
          {dictionaries.map(({ id, name, rows, withdrawn, ...edition }) => (
            <li
              key={id}
              data-testid="bound-dictionary"
              {...stylex.props(rowStyles.line, rowStyles.marked)}
            >
              <Table2Icon aria-hidden {...stylex.props(rowStyles.mark)} />
              <span title={name} {...stylex.props(rowStyles.cut)}>
                {name}
              </span>
              <span {...stylex.props(rowStyles.from)}>
                {withdrawn
                  ? m.lists_withdrawn({ count: rows })
                  : m.lists_edition({ name: labelled(edition), count: rows })}
              </span>
              {editable && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  disabled={bind.isPending}
                  aria-label={m.basis_leave({ name })}
                  title={m.basis_leaveHint()}
                  onClick={() =>
                    bind.mutate({ token, dictionaryIds: ids.filter((one) => one !== id) })
                  }
                >
                  <XIcon aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!editable && dictionaries.length === 0 && (
        <p {...stylex.props(rowStyles.quiet)}>{m.lists_noneBound()}</p>
      )}
      {editable && (
        <div {...stylex.props(rowStyles.keys, dictionaries.length > 0 && rowStyles.after)}>
          <Popover open={choosing} onOpenChange={setChoosing}>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" data-testid="pick-dictionaries-open">
                {m.lists_open()}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              side="top"
              width={420}
              aria-label={m.lists_title()}
              xstyle={styles.pop}
            >
              <Choosing
                key={ids.join(' ')}
                batchId={batchId}
                held={ids}
                busy={bind.isPending}
                onPut={(dictionaryIds) =>
                  bind.mutate({ token, dictionaryIds }, { onSuccess: () => setChoosing(false) })
                }
                onClose={() => setChoosing(false)}
              />
            </PopoverContent>
          </Popover>
        </div>
      )}
    </>
  )
}
