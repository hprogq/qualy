import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { EllipsisVerticalIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { useWhen } from '../../batch/when.ts'
import { Dot, Tag } from './Rows.tsx'
import { PendingList } from './PendingList.tsx'
import { bar } from './form.stylex.ts'
import { type EditorProblem } from './model.ts'
import { type QuestionSaving } from './use-question-saving.ts'
import { type Question } from './use-question.ts'
import * as m from '#messages'

// The one line over a question: what it is called, where it stands, and
// what can be done with it now.
//
// The keys follow the question's own life. One not in use yet is saved, or
// saved and put to use in one press; one in use is saved; one withdrawn is
// brought back. The key that finishes the work is the filled one, and none
// of them is pressable for nothing: a question in use with nothing changed
// has nothing to save, while one that still misses something lets itself be
// pressed and takes the reader to what is missing.

const styles = stylex.create({
  root: {
    display: 'flex',
    minWidth: 0,
    height: 48,
    flexShrink: 0,
    alignItems: 'center',
    gap: 10,
    paddingInlineStart: { default: 24, [bar.narrow]: 8 },
    paddingInlineEnd: { default: 16, [bar.narrow]: 8 },
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
    backgroundColor: tokens.background,
  },
  title: { display: 'flex', minWidth: 0, margin: 0, fontSize: 15, fontWeight: 600 },
  word: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  unset: { color: tokens.mutedForeground },
  quiet: { fontSize: 12, color: tokens.mutedForeground, whiteSpace: 'nowrap' },
  version: { display: { default: 'inline', [bar.tight]: 'none' } },
  standing: { display: { default: 'inline-flex', [bar.narrow]: 'none' } },
  unsaved: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    fontSize: 12,
    color: tokens.warningForeground,
    whiteSpace: 'nowrap',
  },
  unsavedWords: { display: { default: 'inline', [bar.narrow]: 'none' } },
  spacer: { flexGrow: 1 },
  keys: { display: 'inline-flex', flexShrink: 0, alignItems: 'center', gap: 8 },
  // the lesser of two keys goes into the menu where there is no room for both
  second: { display: { default: 'inline-flex', [bar.narrow]: 'none' } },
})

export function QuestionBar({
  question,
  saving,
  lead,
  actions,
  archived,
  narrow,
  onGo,
  onNext,
  onDuplicate,
  onVoid,
  onDelete,
}: {
  question: Question
  saving: QuestionSaving
  /** the way back and to its neighbours, where no column beside the work holds them */
  lead?: ReactNode
  /** what else opens over the question */
  actions?: ReactNode
  /** the round is closed: everything is read and nothing is done */
  archived: boolean
  /** measured: the lesser key has gone into the menu */
  narrow: boolean
  onGo: (problem: EditorProblem) => void
  /** the next question not in use yet, once this one is finished */
  onNext?: (() => void) | undefined
  onDuplicate?: (() => void) | undefined
  /** what may be done to a saved question besides changing it; absent where it may not */
  onVoid?: (() => void) | undefined
  onDelete?: (() => void) | undefined
}) {
  const { draft, item, status, dirty } = question
  const when = useWhen()
  const named = draft.title.trim() !== ''
  const { busy } = saving
  // a thing that is wrong stops a save; one that is only missing is what
  // pressing the key leads to
  const blocked = busy || question.wrong
  const keys = ((): {
    first?: { words: string; run: () => void; off: boolean }
    second?: { words: string; run: () => void; off: boolean }
  } => {
    if (archived) return {}
    if (status === 'voided') {
      return { first: { words: m.items_restore(), run: saving.publish, off: busy } }
    }
    if (status === 'active') {
      return {
        first: { words: m.items_save(), run: () => saving.send(), off: blocked || !dirty },
      }
    }
    if (item !== null && !dirty) {
      return { first: { words: m.items_publish(), run: saving.publish, off: blocked } }
    }
    return {
      first: { words: m.items_saveAndPublish(), run: () => saving.send(true), off: blocked },
      second: { words: m.items_save(), run: () => saving.send(), off: blocked },
    }
  })()
  const revision = item?.currentRevision ?? null
  const acts = [
    ...(narrow && keys.second !== undefined
      ? [
          <DropdownMenuItem
            key="second"
            disabled={keys.second.off}
            onSelect={keys.second.run}
            data-testid="item-save"
          >
            {keys.second.words}
          </DropdownMenuItem>,
        ]
      : []),
    ...(onDuplicate === undefined
      ? []
      : [
          <DropdownMenuItem key="copy" onSelect={onDuplicate} data-testid="item-duplicate">
            {m.items_copy()}
          </DropdownMenuItem>,
        ]),
    ...(onVoid === undefined
      ? []
      : [
          <DropdownMenuItem key="void" disabled={busy} onSelect={onVoid}>
            {m.items_void()}
          </DropdownMenuItem>,
        ]),
  ]
  const menu =
    onDelete === undefined
      ? acts
      : [
          ...acts,
          ...(acts.length === 0 ? [] : [<DropdownMenuSeparator key="rule" />]),
          <DropdownMenuItem key="delete" variant="destructive" disabled={busy} onSelect={onDelete}>
            {m.items_delete()}
          </DropdownMenuItem>,
        ]
  return (
    <header
      {...stylex.props(styles.root)}
      data-testid="question-bar"
      data-standing={status ?? 'new'}
      data-revision={revision?.revisionNo ?? 0}
    >
      {lead}
      {/* the name as it is typed, which is what the form below calls it */}
      <h1 {...stylex.props(styles.title)}>
        <span
          {...stylex.props(styles.word, !named && styles.unset)}
          title={named ? draft.title : undefined}
        >
          {named ? draft.title : m.items_untitled()}
        </span>
      </h1>
      <span {...stylex.props(styles.standing)}>
        <Tag tall testId="item-standing" {...(status === 'active' ? { tone: 'ok' as const } : {})}>
          {(status === 'active'
            ? m.items_structureStatusLive
            : status === 'voided'
              ? m.items_statusVoided
              : m.items_statusDraft)()}
        </Tag>
      </span>
      <span
        {...stylex.props(styles.quiet, styles.version)}
        title={
          revision === null
            ? undefined
            : m.items_savedAt({ when: when.moment(new Date(revision.createdAt).getTime()) })
        }
        data-testid="item-version"
      >
        {revision === null ? m.items_versionNew() : m.items_versionNo({ no: revision.revisionNo })}
      </span>
      {dirty && item !== null && (
        <span {...stylex.props(styles.unsaved)} data-testid="item-unsaved">
          <Dot tone="pending" />
          <span {...stylex.props(styles.unsavedWords)}>{m.items_unsaved()}</span>
        </span>
      )}
      <span {...stylex.props(styles.spacer)} />
      {!archived && status !== 'voided' && (
        <PendingList problems={question.problems} failed={saving.failed} onGo={onGo} />
      )}
      <span {...stylex.props(styles.keys)}>
        {actions}
        {onNext !== undefined && (
          <span {...stylex.props(styles.second)}>
            <Button variant="outline" size="sm" onClick={onNext}>
              {m.items_nextUnpublished()}
            </Button>
          </span>
        )}
        {keys.second !== undefined && (
          <span {...stylex.props(styles.second)}>
            <Button
              variant="outline"
              size="sm"
              disabled={keys.second.off}
              onClick={keys.second.run}
              data-testid={narrow ? undefined : 'item-save'}
            >
              {keys.second.words}
            </Button>
          </span>
        )}
        {keys.first !== undefined && (
          <Button
            size="sm"
            disabled={keys.first.off}
            onClick={keys.first.run}
            data-testid={
              status === 'active'
                ? 'item-save'
                : status === 'voided'
                  ? 'item-restore'
                  : 'item-publish'
            }
            data-blocked={question.wrong}
          >
            {keys.first.words}
          </Button>
        )}
        {menu.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={m.items_moreActions()}>
                <EllipsisVerticalIcon aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">{menu}</DropdownMenuContent>
          </DropdownMenu>
        )}
      </span>
    </header>
  )
}
