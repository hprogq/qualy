import { useMemo, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { cursorPages, useApi, useApiQuery, useLoadFailure, useRunApi } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection, ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { ScrollArea } from '@qualy/ui/scroll-area'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { assessmentApi } from '../../../api.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { ChangeList } from '../ChangeList.tsx'
import { Tag } from '../Rows.tsx'
import { compareDrafts, type Change, type Naming } from '../compare.ts'
import { draftOf, draftOfVersion, type QuestionVersion } from '../draft/reading.ts'
import type { Draft } from '../draft/shape.ts'
import { calculatorOf } from '../reads.ts'
import type { Question } from '../use-question.ts'
import { AREA_LABEL } from '../words.ts'
import * as m from '#messages'

// What the question was: what is unsaved in it first, then every version
// saved, newest first, each by what it changed about the one before.
//
// A version is put back as an edit, never as a save: it lands in the form
// like anything typed there, is read over against what stands, and is saved
// as the next version by the same key as any other change.

const styles = stylex.create({
  room: { minHeight: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  body: { display: 'flex', flexDirection: 'column', gap: 16, padding: 16 },
  quiet: { margin: 0, fontSize: 13, lineHeight: 1.5, color: tokens.mutedForeground },
  unsaved: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: tokens.background,
    padding: 12,
  },
  head: { display: 'flex', minWidth: 0, minHeight: 28, alignItems: 'center', gap: 8 },
  name: { margin: 0, fontSize: 13, fontWeight: 600 },
  spring: { flexGrow: 1 },
  list: { display: 'flex', flexDirection: 'column', margin: 0, padding: 0, listStyleType: 'none' },
  version: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 4,
    paddingTop: { default: 12, ':first-child': 0 },
    paddingBottom: 12,
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
  who: { margin: 0, fontSize: 12, lineHeight: '18px', color: tokens.mutedForeground },
  whoName: { marginInlineEnd: 8, color: tokens.foreground },
  reason: { margin: 0, fontSize: 13, lineHeight: '20px', overflowWrap: 'anywhere' },
  fold: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
    paddingInline: 0,
    paddingBlock: 4,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 12,
    lineHeight: '18px',
    textAlign: 'start',
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
  chevron: {
    width: 14,
    height: 14,
    flexShrink: 0,
    transitionProperty: 'transform',
    transitionDuration: '120ms',
  },
  chevronOpen: { transform: 'rotate(180deg)' },
  more: { alignSelf: 'center' },
})

/** the parts a set of changes is in, once each and in the form's order */
const areasIn = (changes: readonly Change[]): string =>
  [...new Set(changes.map((one) => one.area))]
    .map((area) => AREA_LABEL[area]())
    .join(m.items_listSeparator())

export function Versions({
  question,
  naming,
  readOnly,
}: {
  question: Question
  naming: Naming
  /** nothing can be put back into a question nobody may change */
  readOnly: boolean
}) {
  const { draft, item, dirty, written, proposed, groups, options } = question
  const standing = useMemo(
    () => (item === null ? null : draftOf(item, groups, options)),
    [item, groups, options],
  )
  const unsaved = useMemo(
    () => (standing === null ? [] : compareDrafts(standing, draft, naming)),
    [standing, draft, naming],
  )
  // what replacing what is unsaved would do, asked before it is done
  const [asking, setAsking] = useState<{ version: QuestionVersion | null } | null>(null)
  const replacing = asking?.version ?? null
  const putBack = (version: QuestionVersion) =>
    dirty ? setAsking({ version }) : question.putBack(version)

  return (
    <ScrollArea scrollbars="y" xstyle={styles.room}>
      <div {...stylex.props(styles.body)} data-testid="question-versions">
        {item === null ? (
          <p {...stylex.props(styles.quiet)}>{m.items_versionsNone()}</p>
        ) : (
          <>
            {(dirty || proposed !== undefined) && (
              <section {...stylex.props(styles.unsaved)} data-testid="version-unsaved">
                <div {...stylex.props(styles.head)}>
                  <h3 {...stylex.props(styles.name)}>
                    {proposed?.title ?? m.items_versionUnsaved()}
                  </h3>
                  <span {...stylex.props(styles.spring)} />
                  {!readOnly && (
                    <Button
                      variant="ghost"
                      size="xs"
                      // nothing written here is lost with what somebody else proposed
                      onClick={() => (written ? setAsking({ version: null }) : question.discard())}
                    >
                      {m.items_versionDiscard()}
                    </Button>
                  )}
                </div>
                <ChangeList changes={unsaved} />
              </section>
            )}
            <History
              question={question}
              itemId={item.id}
              naming={naming}
              onPutBack={readOnly || proposed !== undefined ? undefined : putBack}
            />
          </>
        )}
      </div>
      <ConfirmDialog
        open={asking !== null}
        {...(replacing === null
          ? {
              title: m.items_versionDiscardTitle(),
              description: m.items_versionDiscardHint(),
              confirmLabel: m.items_versionDiscard(),
            }
          : {
              title: m.items_versionPutBackTitle({ no: replacing.revisionNo }),
              description: m.items_versionPutBackHint(),
              confirmLabel: m.items_versionPutBack(),
            })}
        cancelLabel={commonMessages.action_cancel()}
        onConfirm={() => {
          if (replacing === null) question.discard()
          else question.putBack(replacing)
          setAsking(null)
        }}
        onCancel={() => setAsking(null)}
      />
    </ScrollArea>
  )
}

function History({
  question,
  itemId,
  naming,
  onPutBack,
}: {
  question: Question
  itemId: string
  naming: Naming
  onPutBack: ((version: QuestionVersion) => void) | undefined
}) {
  const { item, groups, options, draft } = question
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const run = useRunApi()
  const failure = useLoadFailure()
  const read = useInfiniteQuery({
    queryKey: [
      ...query.assessment.listItemRevisions.key({ params: { itemId }, query: {} }),
      'history',
    ],
    queryFn: ({ pageParam }) =>
      run(
        api.assessment.listItemRevisions({
          params: { itemId },
          query: pageParam === undefined ? {} : { cursor: pageParam },
        }),
      ),
    ...cursorPages,
  })
  const versions = useMemo(
    () => (read.data?.pages ?? []).flatMap((page) => page.revisions),
    [read.data],
  )
  const drafts = useMemo(
    (): readonly Draft[] =>
      item === null
        ? []
        : versions.map((version) => draftOfVersion(item, version, groups, options)),
    [versions, item, groups, options],
  )
  const ruleNow = JSON.stringify(calculatorOf(draft))
  /** what one version changed about the one before, or null while that one is not read */
  const changesOf = (at: number): readonly Change[] | null => {
    const [now, was] = [drafts[at], drafts[at + 1]]
    if (now === undefined || was === undefined) return null
    // the parameters are named by the rule in hand, where it is the same rule
    const contract = JSON.stringify(calculatorOf(now)) === ruleNow ? naming.contract : null
    return compareDrafts(was, now, { ...naming, contract })
  }

  return (
    <AsyncSection
      pending={read.isPending}
      error={read.isError ? failure.of(read.error) : null}
      retrying={read.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void (read.isFetchNextPageError ? read.fetchNextPage() : read.refetch())}
    >
      <ol {...stylex.props(styles.list)} aria-label={m.items_versions()}>
        {versions.map((version, index) => (
          <Version
            key={version.id}
            version={version}
            author={version.authorName}
            newest={index === 0}
            first={index === versions.length - 1 && !read.hasNextPage}
            changes={changesOf(index)}
            onPutBack={
              onPutBack === undefined || index === 0 ? undefined : () => onPutBack(version)
            }
          />
        ))}
      </ol>
      {read.hasNextPage && (
        <Button
          variant="outline"
          size="sm"
          {...stylex.props(styles.more)}
          disabled={read.isFetching}
          onClick={() => void read.fetchNextPage()}
        >
          {m.items_versionsOlder()}
        </Button>
      )}
    </AsyncSection>
  )
}

function Version({
  version,
  author,
  newest,
  first,
  changes,
  onPutBack,
}: {
  version: QuestionVersion
  author: string | null
  /** the version in force, which opens saying what it changed */
  newest: boolean
  /** the one the question began with */
  first: boolean
  changes: readonly Change[] | null
  onPutBack: (() => void) | undefined
}) {
  const when = useWhen()
  const [open, setOpen] = useState(newest)
  return (
    <li
      {...stylex.props(styles.version)}
      data-testid="question-version"
      data-revision={version.revisionNo}
    >
      <div {...stylex.props(styles.head)}>
        <h3 {...stylex.props(styles.name)}>{m.items_versionNo({ no: version.revisionNo })}</h3>
        {newest && <Tag>{m.items_versionNow()}</Tag>}
        <span {...stylex.props(styles.spring)} />
        {onPutBack !== undefined && (
          <Button variant="ghost" size="xs" onClick={onPutBack} data-testid="version-put-back">
            {m.items_versionPutBack()}
          </Button>
        )}
      </div>
      <p {...stylex.props(styles.who)}>
        {author !== null && <span {...stylex.props(styles.whoName)}>{author}</span>}
        <time dateTime={version.createdAt}>
          {when.moment(new Date(version.createdAt).getTime())}
        </time>
      </p>
      {version.reason !== null && version.reason.trim() !== '' && (
        <p {...stylex.props(styles.reason)} data-testid="version-reason">
          {version.reason}
        </p>
      )}
      {first ? (
        <p {...stylex.props(styles.quiet)}>{m.items_versionFirst()}</p>
      ) : changes === null ? null : (
        <>
          <button
            type="button"
            {...stylex.props(styles.fold)}
            aria-expanded={open}
            onClick={() => setOpen((was) => !was)}
            data-testid="version-changes"
          >
            <ChevronDownIcon
              aria-hidden
              {...stylex.props(styles.chevron, open && styles.chevronOpen)}
            />
            {changes.length === 0
              ? m.items_changeNone()
              : m.items_versionChanged({ parts: areasIn(changes) })}
          </button>
          {open && changes.length > 0 && <ChangeList changes={changes} />}
        </>
      )}
    </li>
  )
}
