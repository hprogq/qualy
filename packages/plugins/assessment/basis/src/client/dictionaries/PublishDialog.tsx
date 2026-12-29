import { PublishWindow } from '../kit/PublishWindow.tsx'
import * as m from '#messages'

/** the last look at what was changed before it is what others look things up in */
export function PublishDialog({
  first,
  used,
  sums,
  repeated,
  busy,
  onPublish,
  onCompare,
  onRepeated,
  onClose,
}: {
  /** nothing of it was ever published */
  readonly first: boolean
  /** a round refers to it, and goes on with the edition it has */
  readonly used: boolean
  readonly sums: {
    readonly rows: number
    readonly changed: number
    readonly added: number
    readonly removed: number
  }
  /** how much of it is there more than once */
  readonly repeated: number
  readonly busy: boolean
  readonly onPublish: (label: string) => void
  readonly onCompare: () => void
  readonly onRepeated: () => void
  readonly onClose: () => void
}) {
  const { rows, changed, added, removed } = sums
  const said = first
    ? [m.rows_total({ count: rows })]
    : [
        ...(changed === 0 ? [] : [m.publish_changed({ count: changed })]),
        ...(added === 0 ? [] : [m.publish_added({ count: added })]),
        ...(removed === 0 ? [] : [m.publish_removed({ count: removed })]),
        ...(changed + added + removed === 0 ? [m.publish_fields()] : []),
      ]
  return (
    <PublishWindow
      testId="dictionary-publish"
      title={first ? m.dictionary_publishFirst() : m.dictionary_publishNew()}
      placeholder={m.dictionary_labelPlaceholder()}
      sums={said}
      see={[
        ...(first ? [] : [{ name: m.publish_compare(), onSee: onCompare }]),
        ...(repeated > 0
          ? [{ name: m.publish_repeated({ count: repeated }), onSee: onRepeated }]
          : []),
      ]}
      says={used ? m.dictionary_usesKeep() : m.dictionary_publishHint()}
      busy={busy}
      onPublish={onPublish}
      onClose={onClose}
    />
  )
}
