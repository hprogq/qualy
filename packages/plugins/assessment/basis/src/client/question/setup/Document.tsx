import { Suspense, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon, Table2Icon, XIcon } from 'lucide-react'
import type {
  QuestionBasisContext,
  QuestionBasisDesk,
  QuestionBasisPart,
} from '@qualy/plugin-assessment/surfaces'
import { useBringing } from '@qualy/ui/brought-ahead'
import { Button } from '@qualy/ui/button'
import { IconKey } from '@qualy/ui/icon-key'
import { Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { PART } from '../../../question/words.ts'
import { labelled } from '../../kit/edition-name.ts'
import { AiKey } from '../../kit/Sparkle.tsx'
import { type CitedCharter, citedIn } from '../cited.ts'
import { useRoundCharters } from '../use-bound.ts'
import { useDesk } from '../use-desk.ts'
import type { BoundDictionary } from '../use-dictionaries.ts'
import { useReaders } from '../use-readers.tsx'
import {
  LaterCharter,
  LaterDictionary,
  MoveClauses,
  PickClauses,
  PickDictionaries,
  windowsAhead,
} from '../windows/index.ts'
import { Cited, NewsKey, RefusedLine } from './Cited.tsx'
import { CitedHand, ListedHand } from './CitedHand.tsx'
import * as m from '#messages'

// What everybody a question is for may read of what it goes by, on the page
// that is set on: the clauses of the regulations, and the lists names are
// looked up in. Nothing here is saved by itself: it goes with the question.

const styles = stylex.create({
  acts: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginBlockStart: { default: 14, ':first-child': 0, [breakpoints.phone]: 16 },
    marginInlineStart: { default: -11, [breakpoints.phone]: 0 },
  },
  key: {
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
    flexShrink: { default: 0, [breakpoints.phone]: 1 },
    flexBasis: { default: 'auto', [breakpoints.phone]: 0 },
    height: { default: null, [breakpoints.phone]: 46 },
    justifyContent: 'center',
    borderRadius: { default: null, [breakpoints.phone]: 11 },
    fontSize: { default: null, [breakpoints.phone]: 15.5 },
    boxShadow: { default: null, [breakpoints.phone]: `inset 0 0 0 1px ${tokens.border}` },
  },
  listed: {
    display: 'flex',
    minHeight: 28,
    alignItems: 'center',
    gap: 12,
    marginBlockStart: { default: 12, ':first-child': 0 },
  },
  glyph: { width: 16, height: 16, flexShrink: 0, color: tokens.mutedForeground },
  words: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexWrap: 'nowrap',
    alignItems: 'center',
    columnGap: 10,
  },
  wordsBroken: { flexWrap: 'wrap' },
  name: {
    minWidth: 0,
    maxWidth: '100%',
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    overflow: 'hidden',
    fontFamily: 'inherit',
    fontSize: 15,
    lineHeight: '26px',
    fontWeight: 600,
    textAlign: 'start',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: 'inherit',
    backgroundColor: 'transparent',
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 30%, transparent)`,
    textUnderlineOffset: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  edition: {
    flexShrink: 0,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  leave: {
    opacity: {
      default: 0,
      [stylex.when.ancestor(':hover')]: 1,
      ':focus-within': 1,
      '@media (hover: none)': 1,
    },
  },
  // what is to be let go of has its way out in sight
  leaveNow: { opacity: 1 },
  none: { margin: 0, lineHeight: '26px', color: tokens.mutedForeground },
})

type Asked =
  | { readonly kind: 'clauses'; readonly first: 'charters' | 'related' }
  | { readonly kind: 'dictionaries' }
  | { readonly kind: 'later' | 'move'; readonly charterId: string }
  | { readonly kind: 'rows'; readonly dictionaryId: string }

export function Document({
  context,
  desk: { part, ...given },
}: {
  context: QuestionBasisContext
  desk: { readonly part: (part: QuestionBasisPart) => React.ReactNode } & QuestionBasisDesk
}) {
  const { batchId } = context
  const desk = useDesk(context, given)
  const failure = useLoadFailure()
  useBringing(...windowsAhead)
  const assisted = useRoundCharters(batchId, !given.readOnly).data?.assisted === true
  const [asked, setAsked] = useState<Asked | null>(null)
  // each opening begins anew
  const [turn, setTurn] = useState(0)
  const shown = useLingering(asked)
  const { value, readOnly, put } = desk
  const hand = useIsMobile()
  const [OneCited, OneListed] = hand ? [CitedHand, ListedHand] : [Cited, Listed]
  const { read, windows } = useReaders(
    batchId,
    value?.clauses ?? [],
    // in the hand a dictionary is let go of where it is read
    hand && !readOnly && value !== undefined
      ? (id) => put({ dictionaries: value.dictionaries.filter((one) => one.id !== id) })
      : undefined,
  )
  if (value === undefined) {
    const waits =
      desk.error === null ? (
        <Words w={220} />
      ) : (
        <LoadFailure
          size="section"
          failure={failure.of(desk.error)}
          onRetry={desk.retry}
          retrying={desk.retrying}
        />
      )
    return part({ name: m.basis_clauses(), children: waits })
  }
  const { clauses, dictionaries } = value
  // what the last save could not take is said by where it stands in what was sent
  const wrong = new Set(given.refused[PART])
  const among = (name: string, list: readonly { readonly id: string }[]) =>
    new Set(list.flatMap(({ id }, at) => (wrong.has(`${name}.${String(at)}`) ? [id] : [])))
  const refused = {
    clauses: among('clauses', clauses),
    dictionaries: among('dictionaries', dictionaries),
  }
  const charters = citedIn(clauses)
  const ask = (next: Asked) => {
    setTurn((count) => count + 1)
    setAsked(next)
  }
  const shut = () => setAsked(null)
  const at = { batchId, open: asked !== null, onClose: shut }
  const charterOf = (id: string): CitedCharter | undefined =>
    charters.find((charter) => charter.id === id)
  const later =
    shown?.kind === 'rows' ? dictionaries.find(({ id }) => id === shown.dictionaryId) : undefined
  const from =
    shown?.kind === 'later' || shown?.kind === 'move' ? charterOf(shown.charterId) : undefined
  return (
    <>
      {part({
        name: m.basis_clauses(),
        note: clauses.length === 0 ? undefined : m.basis_clauseMany({ count: clauses.length }),
        children: (
          <>
            {charters.map((charter) => (
              <OneCited
                key={charter.id}
                charter={charter}
                readOnly={readOnly}
                refused={refused.clauses}
                onRead={(clauseId) =>
                  read({
                    kind: 'charter',
                    charterId: charter.id,
                    ...(clauseId === undefined ? {} : { clauseId }),
                  })
                }
                onNews={(kind) => ask({ kind, charterId: charter.id })}
                onScope={(open) =>
                  put({
                    clauses: clauses.map((clause) =>
                      clause.charterId === charter.id ? { ...clause, open } : clause,
                    ),
                  })
                }
                onLeave={(ids) => put({ clauses: clauses.filter(({ id }) => !ids.includes(id)) })}
                onMove={() => ask({ kind: 'move', charterId: charter.id })}
              />
            ))}
            {readOnly ? (
              clauses.length === 0 && <p {...stylex.props(styles.none)}>{m.basis_noClauses()}</p>
            ) : (
              <div {...stylex.props(styles.acts)}>
                <Button
                  variant="ghost"
                  size="sm"
                  data-testid="cite-add"
                  className={stylex.props(styles.key).className}
                  onClick={() => ask({ kind: 'clauses', first: 'charters' })}
                >
                  <PlusIcon aria-hidden />
                  {m.pick_title()}
                </Button>
                {assisted && (
                  <AiKey
                    xstyle={styles.key}
                    onClick={() => ask({ kind: 'clauses', first: 'related' })}
                  >
                    {m.pick_related()}
                  </AiKey>
                )}
              </div>
            )}
          </>
        ),
      })}
      {part({
        name: m.basis_dictionaries(),
        note:
          dictionaries.length === 0
            ? undefined
            : m.cite_dictionaryMany({ count: dictionaries.length }),
        children: (
          <>
            {dictionaries.map((one) => (
              <OneListed
                key={one.id}
                dictionary={one}
                readOnly={readOnly}
                refused={refused.dictionaries.has(one.id)}
                onRead={() => read({ kind: 'dictionary', dictionary: one })}
                onNews={() => ask({ kind: 'rows', dictionaryId: one.id })}
                onLeave={() =>
                  put({ dictionaries: dictionaries.filter(({ id }) => id !== one.id) })
                }
              />
            ))}
            {readOnly ? (
              dictionaries.length === 0 && (
                <p {...stylex.props(styles.none)}>{m.lists_noneBound()}</p>
              )
            ) : (
              <div {...stylex.props(styles.acts)}>
                <Button
                  variant="ghost"
                  size="sm"
                  data-testid="cite-dictionary"
                  className={stylex.props(styles.key).className}
                  onClick={() => ask({ kind: 'dictionaries' })}
                >
                  <PlusIcon aria-hidden />
                  {m.lists_open()}
                </Button>
              </div>
            )}
          </>
        ),
      })}
      {windows}
      <Suspense fallback={null}>
        {shown?.kind === 'clauses' && (
          <PickClauses
            key={turn}
            {...at}
            assisted={assisted}
            held={clauses}
            first={shown.first}
            question={{ item: context.item, content: given.question }}
            onTake={(next) => put({ clauses: next })}
          />
        )}
        {shown?.kind === 'dictionaries' && (
          <PickDictionaries
            key={turn}
            {...at}
            held={dictionaries}
            onTake={(next) => put({ dictionaries: next })}
          />
        )}
        {shown?.kind === 'later' && from !== undefined && from.later !== null && (
          <LaterCharter
            key={turn}
            {...at}
            assisted={assisted}
            charter={{ ...from, later: from.later }}
            held={clauses}
            onTake={(next) => put({ clauses: next })}
          />
        )}
        {shown?.kind === 'move' && from !== undefined && (
          <MoveClauses
            key={turn}
            {...at}
            charter={from}
            held={clauses}
            onTake={(next) => put({ clauses: next })}
          />
        )}
        {later !== undefined && later.later !== null && (
          <LaterDictionary
            key={turn}
            {...at}
            dictionary={{ ...later, later: later.later }}
            held={dictionaries}
            onTake={(next) => put({ dictionaries: next })}
          />
        )}
      </Suspense>
    </>
  )
}

function Listed({
  dictionary: { name, rows, withdrawn, later, ...edition },
  readOnly,
  refused,
  onRead,
  onNews,
  onLeave,
}: {
  dictionary: BoundDictionary
  readOnly: boolean
  refused: boolean
  onRead: () => void
  onNews: () => void
  onLeave: () => void
}) {
  return (
    <div data-testid="cited-dictionary" {...stylex.props(stylex.defaultMarker(), styles.listed)}>
      <Table2Icon aria-hidden {...stylex.props(styles.glyph)} />
      <span {...stylex.props(styles.words, refused && styles.wordsBroken)}>
        <button
          type="button"
          aria-haspopup="dialog"
          title={name}
          onClick={onRead}
          {...stylex.props(styles.name)}
        >
          {name}
        </button>
        <span {...stylex.props(styles.edition)}>
          {withdrawn
            ? m.lists_withdrawn({ count: rows })
            : m.lists_edition({ name: labelled(edition), count: rows })}
        </span>
        {!readOnly && later !== null && !withdrawn && (
          <NewsKey onOpen={onNews}>{m.basis_newer()}</NewsKey>
        )}
        {refused && <RefusedLine />}
      </span>
      {!readOnly && (
        <span {...stylex.props(styles.leave, refused && styles.leaveNow)}>
          <IconKey label={m.basis_leave({ name })} hint={m.basis_leaveHint()} onClick={onLeave}>
            <XIcon aria-hidden size={15} />
          </IconKey>
        </span>
      )}
    </div>
  )
}
