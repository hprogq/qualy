import { type ReactNode, useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { GripVerticalIcon, PlusIcon, XIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { FolioFoot, FootSpace } from '@qualy/ui/folio'
import { IconKey } from '@qualy/ui/icon-key'
import { Input } from '@qualy/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useReorder } from '@qualy/ui/use-reorder'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { KINDS } from '../../../dictionaries/columns.ts'
import { basisApi, type ColumnKind, type DictionaryEdition } from '../../api.ts'
import { Bar, Work } from '../../charter/Bar.tsx'
import { dictionaryWords, KIND, roleWords } from '../../words/dictionary-words.ts'
import { type ColumnLine, type ColumnProblem, useColumnsDraft } from './use-columns-draft.ts'
import * as m from '#messages'

// The columns of a dictionary: what each is called, what stands in it, and
// which of them says what a row is called and what else it is called.

const COLUMNS = '34px minmax(150px, 1.1fr) 128px 128px minmax(150px, 1.6fr) 40px'

const styles = stylex.create({
  head: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 2,
    display: 'grid',
    gridTemplateColumns: COLUMNS,
    columnGap: 10,
    alignItems: 'center',
    height: 38,
    paddingInline: '14px 20px',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 13,
    fontWeight: 500,
    backgroundColor: tokens.surfaceInset,
  },
  list: { margin: 0, padding: 0, listStyle: 'none' },
  line: {
    display: 'grid',
    gridTemplateColumns: COLUMNS,
    columnGap: 10,
    alignItems: 'center',
    minHeight: 54,
    boxSizing: 'border-box',
    paddingBlock: 8,
    paddingInline: '14px 20px',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
  },
  lifted: { opacity: 0.55 },
  before: { boxShadow: `inset 0 2px 0 0 ${tokens.primary}` },
  after: { boxShadow: `inset 0 -2px 0 0 ${tokens.primary}` },
  handle: {
    display: 'grid',
    width: 28,
    height: 32,
    placeItems: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: 6,
    backgroundColor: 'transparent',
    color: {
      default: `color-mix(in oklab, ${tokens.foreground} 26%, transparent)`,
      ':hover': tokens.foreground,
    },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'grab', ':active': 'grabbing' },
    touchAction: 'none',
  },
  quiet: { color: tokens.mutedForeground },
  strong: { fontWeight: 600 },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  field: { display: 'grid', minWidth: 0, gap: 3 },
  wrong: { fontSize: 12.5, lineHeight: '18px', color: tokens.danger },
  note: {
    margin: 0,
    paddingBlock: 16,
    paddingInline: 24,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
  },
})

const PROBLEM: Readonly<Record<ColumnProblem, () => string>> = {
  'no-name': m.columns_problemNoName,
  twice: m.columns_problemTwice,
  'no-options': m.columns_problemNoOptions,
}

/** a role as a choice of a list, which has no use for one without a name */
const PLAIN = 'plain'
const ROLES = ['name', 'other-names', PLAIN] as const

function Line({
  line,
  problem,
  first,
  onPut,
  onDrop,
  children,
}: {
  readonly line: ColumnLine
  readonly problem: ColumnProblem | undefined
  /** the hand goes to its name as it is added */
  readonly first: boolean
  readonly onPut: (to: Partial<Omit<ColumnLine, 'id' | 'key'>>) => void
  readonly onDrop: () => void
  /** the way to move it */
  readonly children: ReactNode
}) {
  const { name, kind, role, options } = line
  const box = useRef<HTMLSpanElement | null>(null)
  const [left, setLeft] = useState<{ readonly name?: true; readonly options?: true }>({})
  const wrong =
    problem === undefined || !(problem === 'no-options' ? left.options : left.name)
      ? undefined
      : problem
  useEffect(() => {
    if (!first) return
    const input = box.current?.querySelector('input')
    input?.focus()
    input?.select()
    input?.scrollIntoView({ block: 'nearest' })
  }, [first])
  return (
    <>
      {children}
      <span ref={box} {...stylex.props(styles.field)}>
        <Input
          aria-label={m.columns_nameOf({ name })}
          aria-invalid={wrong === 'no-name' || wrong === 'twice' || undefined}
          placeholder={m.columns_namePlaceholder()}
          value={name}
          maxLength={63}
          onChange={(event) => onPut({ name: event.target.value })}
          onBlur={() => setLeft((before) => ({ ...before, name: true }))}
        />
        {(wrong === 'no-name' || wrong === 'twice') && (
          <span role="alert" {...stylex.props(styles.wrong)}>
            {PROBLEM[wrong]()}
          </span>
        )}
      </span>
      <Select
        value={kind}
        disabled={role !== null}
        onValueChange={(next) => onPut({ kind: next as ColumnKind })}
      >
        <SelectTrigger aria-label={m.columns_kindOf({ name })}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {KINDS.map((one) => (
            <SelectItem key={one} value={one}>
              {KIND[one][0]()}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={role ?? PLAIN}
        // the names have to stand somewhere: another column takes them over
        disabled={role === 'name'}
        onValueChange={(next) =>
          onPut({ role: next === PLAIN ? null : (next as 'name' | 'other-names') })
        }
      >
        <SelectTrigger aria-label={m.columns_roleOf({ name })}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ROLES.map((one) => (
            <SelectItem key={one} value={one}>
              {one === PLAIN ? m.columns_noRole() : roleWords(one)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {kind === 'choice' && role === null ? (
        <span {...stylex.props(styles.field)}>
          <Input
            aria-label={m.columns_optionsOf({ name })}
            aria-invalid={wrong === 'no-options' || undefined}
            placeholder={m.columns_optionsPlaceholder()}
            value={options}
            maxLength={4000}
            onChange={(event) => onPut({ options: event.target.value })}
            onBlur={() => setLeft((before) => ({ ...before, options: true }))}
          />
          {wrong === 'no-options' && (
            <span role="alert" {...stylex.props(styles.wrong)}>
              {PROBLEM[wrong]()}
            </span>
          )}
        </span>
      ) : (
        <span />
      )}
      {role === 'name' ? (
        <span />
      ) : (
        <IconKey label={m.columns_remove({ name })} onClick={onDrop}>
          <XIcon size={15} aria-hidden />
        </IconKey>
      )}
    </>
  )
}

const Head = () => (
  <div aria-hidden {...stylex.props(styles.head)}>
    <span />
    <span>{m.columns_column()}</span>
    <span>{m.columns_kind()}</span>
    <span>{m.columns_role()}</span>
    <span>{m.columns_options()}</span>
    <span />
  </div>
)

export function ColumnsPane({
  dictionaryId,
  edition,
  older,
  writable,
  end,
}: {
  readonly dictionaryId: string
  readonly edition: DictionaryEdition
  /** what an edition that is not the one at hand is called */
  readonly older?: string | undefined
  readonly writable: boolean
  readonly end: ReactNode
}) {
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const draft = useColumnsDraft(edition.columns)
  const [added, setAdded] = useState<string | null>(null)
  const reorder = useReorder(draft.lines.length, draft.move)
  const save = useApiMutation({
    mutationFn: () =>
      assessmentBasis.putDictionaryColumns({
        params: { dictionaryId },
        payload: { revision: edition.revision, columns: draft.wishes() },
      }),
    onSuccess: () => {
      draft.reset()
      toast.success(m.columns_saved())
    },
    onError: (error) => toast.error(dictionaryWords(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.key() }),
  })
  return (
    <Work
      label={m.columns_title()}
      bar={
        <Bar
          title={m.columns_title()}
          note={[
            ...(older === undefined ? [] : [older]),
            m.columns_many({ count: draft.lines.length }),
          ].join(m.dictionary_comma())}
        >
          {writable && (
            <Button
              variant="outline"
              disabled={draft.full}
              onClick={() => setAdded(draft.add())}
              data-testid="column-add"
            >
              <PlusIcon aria-hidden />
              {m.columns_add()}
            </Button>
          )}
          {!draft.changed && end}
        </Bar>
      }
      foot={
        draft.changed && (
          <FolioFoot acting label={m.columns_unsaved()}>
            <FootSpace>
              <strong>{m.columns_unsaved()}</strong>
              {draft.gone > 0 && (
                <span {...stylex.props(styles.quiet)}>
                  {' '}
                  {m.columns_gone({ count: draft.gone })}
                </span>
              )}
            </FootSpace>
            <Button variant="outline" disabled={save.isPending} onClick={draft.reset}>
              {m.columns_discard()}
            </Button>
            <Button
              data-testid="columns-save"
              disabled={save.isPending || draft.problems.size > 0}
              onClick={() => save.mutate()}
            >
              {m.common_save()}
            </Button>
          </FolioFoot>
        )
      }
    >
      <Head />
      <ul aria-label={m.columns_title()} {...stylex.props(styles.list)}>
        {draft.lines.map((line, at) => {
          const edge = reorder.edge(at)
          return (
            <li
              key={line.id}
              data-testid="column-line"
              {...(writable ? reorder.row(at) : {})}
              {...stylex.props(
                styles.line,
                reorder.lifted(at) && styles.lifted,
                edge === 'before' && styles.before,
                edge === 'after' && styles.after,
              )}
            >
              {writable ? (
                <Line
                  line={line}
                  problem={draft.problems.get(line.id)}
                  first={added === line.id}
                  onPut={(to) => draft.put(line.id, to)}
                  onDrop={() => draft.drop(line.id)}
                >
                  <button
                    type="button"
                    aria-label={m.columns_move({ name: line.name })}
                    title={m.columns_moveHint()}
                    {...reorder.handle(at)}
                    {...stylex.props(styles.handle)}
                  >
                    <GripVerticalIcon size={15} aria-hidden />
                  </button>
                </Line>
              ) : (
                <>
                  <span />
                  <span {...stylex.props(styles.cut, line.role === 'name' && styles.strong)}>
                    {line.name}
                  </span>
                  <span>{KIND[line.kind][0]()}</span>
                  <span>{line.role === null ? '' : roleWords(line.role)}</span>
                  <span title={line.options} {...stylex.props(styles.cut, styles.quiet)}>
                    {line.options}
                  </span>
                </>
              )}
            </li>
          )
        })}
      </ul>
      {writable && <p {...stylex.props(styles.note)}>{m.columns_note()}</p>}
    </Work>
  )
}
