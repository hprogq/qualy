import * as stylex from '@stylexjs/stylex'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { ToldNote } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Dictionary, DictionaryEdition } from '../api.ts'
import { before, editionsIn, useComparison } from './editions/use-comparison.ts'
import * as m from '#messages'

const styles = stylex.create({
  sums: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 28,
    rowGap: 4,
    paddingBlock: 11,
    paddingInline: 16,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surfaceInset,
    fontSize: 14,
  },
  sum: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 7,
    color: tokens.surfaceMutedForeground,
  },
  many: {
    fontSize: 17,
    fontWeight: 600,
    color: tokens.foreground,
    fontVariantNumeric: 'tabular-nums',
  },
  see: { marginInlineStart: 'auto' },
  // beside the first line of what is said, without making it any taller
  act: { display: 'flex', height: 21, flexShrink: 0, alignItems: 'center' },
  says: {
    margin: 0,
    fontSize: 14,
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
  },
})

/** the last look at what was changed before it is what others look things up in */
export function PublishDialog({
  dictionary,
  draft,
  busy,
  onPublish,
  onCompare,
  onRepeated,
  onClose,
}: {
  readonly dictionary: Dictionary
  readonly draft: DictionaryEdition
  readonly busy: boolean
  readonly onPublish: () => void
  readonly onCompare: () => void
  readonly onRepeated: () => void
  readonly onClose: () => void
}) {
  const from = before(editionsIn(dictionary), draft)
  const { data } = useComparison(dictionary.id, from, draft, 1)
  // everything that is otherwise and no row is about the columns
  const columns = data === undefined ? 0 : draft.changes - data.changed - data.added - data.removed
  const sums: readonly (readonly [string, number | undefined])[] =
    from === undefined
      ? [[m.dictionaries_rows(), draft.rows]]
      : [
          [m.change_changed(), data?.changed],
          [m.change_added(), data?.added],
          [m.change_removed(), data?.removed],
          ...(columns > 0 ? [[m.columns_title(), columns] as const] : []),
        ]
  return (
    <FormDialog
      open
      restfulFocus
      title={m.publish_title({ number: draft.number })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button data-testid="dictionary-publish" disabled={busy} onClick={onPublish}>
            {m.act_publish()}
          </Button>
        </>
      }
    >
      <div {...stylex.props(styles.sums)}>
        {sums.map(([word, many]) => (
          <span key={word} {...stylex.props(styles.sum)}>
            {word}
            <span {...stylex.props(styles.many)}>
              {many === undefined ? '' : m.rail_many({ count: many })}
            </span>
          </span>
        ))}
        {from !== undefined && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onCompare}
            className={stylex.props(styles.see).className}
          >
            {m.publish_compare()}
          </Button>
        )}
      </div>
      {draft.repeated > 0 && (
        <ToldNote
          due
          act={
            <span {...stylex.props(styles.act)}>
              <Button variant="ghost" size="sm" onClick={onRepeated}>
                {m.dictionary_seeRepeated()}
              </Button>
            </span>
          }
        >
          {m.dictionary_publishRepeated({ count: draft.repeated })}
        </ToldNote>
      )}
      <p {...stylex.props(styles.says)}>
        {from !== undefined && dictionary.uses > 0
          ? m.version_usesNote({ number: from.number })
          : m.dictionary_publishHint()}
      </p>
    </FormDialog>
  )
}
