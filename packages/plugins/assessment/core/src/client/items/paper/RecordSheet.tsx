import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { FolioBody, FolioHead, FolioLine, FolioSheet, FolioTabs } from '@qualy/ui/folio'
import { SearchField } from '@qualy/ui/screen'
import { Tabs } from '@qualy/ui/tabs'
import { ChangeList } from '../../changes/ChangeList.tsx'
import { itemKey } from '../question-keys.ts'
import { actWords, changeLines, subjectWords } from './changes.ts'
import type { PaperWork } from './use-paper.ts'
import type { Press } from './use-press.ts'
import { type Kind, KINDS, usePaperChanges } from './use-changes.ts'
import * as m from '#messages'

// What was changed about the questions and the groups of the round, latest
// first, with who did it and why.

const styles = stylex.create({
  tabs: { flexShrink: 0 },
  search: { width: 240 },
})

const KIND_WORD: Readonly<Record<Kind, () => string>> = {
  all: () => m.items_structureStatusAll(),
  item: () => m.paper_kindQuestions(),
  group: () => m.paper_kindGroups(),
}

/** the list itself, at a desk and in the hand */
export function RecordList({
  work,
  kind,
  find,
  press,
}: {
  work: PaperWork
  kind: Kind
  find: string
  /** a question of them that is still there is a press away; none in the hand, where that is a page */
  press: Press
}) {
  const listed = useList()
  const { read, changes } = usePaperChanges(work.batchId, kind, find)
  const there = (id: string) => work.tree.questions.some(({ item }) => item?.id === id)
  return (
    <ChangeList
      read={read}
      testId="paper-change"
      sought={find}
      none={find.trim() === '' && kind === 'all' ? m.paper_noChanges() : m.paper_noChangesFound()}
      changes={changes.map((change) => ({
        id: change.id,
        at: change.at,
        what: actWords(change),
        subject: {
          name: subjectWords(change),
          ...(change.version === null ? {} : { note: m.items_versionNo({ no: change.version }) }),
          ...(change.kind === 'item'
            ? there(change.subjectId)
              ? {
                  onPress: (event) =>
                    press.at(event, { kind: 'item', key: itemKey(change.subjectId) }),
                }
              : {}
            : work.tree.groupOf(change.subjectId) === undefined
              ? {}
              : { onPress: (event) => press.at(event, { kind: 'group', key: change.subjectId }) }),
        },
        lines: changeLines(change, listed),
        reason: change.reason,
        by: change.actorName,
        kind: change.act,
      }))}
    />
  )
}

export function RecordSheet({ work, press }: { work: PaperWork; press: Press }) {
  const [kind, setKind] = useState<Kind>('all')
  const [find, setFind] = useState('')
  return (
    <FolioSheet label={m.paper_record()}>
      <FolioHead
        page={m.items_tab()}
        title={m.paper_record()}
        contentsLabel={m.paper_contents()}
        tools={
          <SearchField
            name="change-search"
            value={find}
            onChange={setFind}
            label={m.paper_recordSearch()}
            xstyle={styles.search}
          />
        }
      />
      <Tabs value={kind} onValueChange={(next) => setKind(next as Kind)} xstyle={styles.tabs}>
        <FolioLine>
          <FolioTabs
            label={m.paper_record()}
            chosen={kind}
            tabs={KINDS.map((value) => ({ value, name: KIND_WORD[value]() }))}
          />
        </FolioLine>
      </Tabs>
      <FolioBody inset>
        <RecordList {...{ work, kind, find, press }} />
      </FolioBody>
    </FolioSheet>
  )
}
