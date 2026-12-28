import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import {
  Folio,
  FolioBody,
  FolioHead,
  FolioKey,
  FolioSheet,
  HandLine,
  HandWaits,
} from '@qualy/ui/folio'
import { Seek } from '@qualy/web-table/seek'
import * as m from '#messages'

// Formulas in the hand, one's own or the ones others offer: a line to each, and
// the formula itself a press away.

const styles = stylex.create({
  list: { margin: 0, padding: 0, listStyle: 'none' },
})

export interface PhoneLine {
  readonly id: string
  readonly name: string
  readonly about: string | null
  /** a word on how it stands, beside its name */
  readonly tag?: ReactNode
  /** whose it is, before what it works out */
  readonly aside?: string | null
}

export function ListPhone({
  title,
  testId,
  rows,
  onOpen,
  linkOf,
  search,
  onSearch,
  onNew,
  empty,
  foot,
}: {
  readonly title: string
  readonly testId: { readonly list: string; readonly row: string }
  /** missing for as long as they are on their way */
  readonly rows: readonly PhoneLine[] | undefined
  /** shows one on this page */
  readonly onOpen?: (id: string) => void
  /** or leads to a page of its own */
  readonly linkOf?: (id: string, children: ReactNode, className: string) => ReactNode
  readonly search: string
  readonly onSearch: (search: string) => void
  readonly onNew?: (() => void) | undefined
  /** what stands in the place of a list with nothing in it */
  readonly empty: ReactNode
  /** which of a long list these are, and the way to the others */
  readonly foot?: ReactNode
}) {
  return (
    <Folio label={title} opened="">
      <FolioSheet>
        <FolioHead
          ruled
          page={title}
          title={title}
          tools={<Seek label={m.list_search()} sought={search} onSeek={onSearch} />}
          {...(onNew === undefined
            ? {}
            : {
                keys: (
                  <FolioKey
                    data-testid="formula-new"
                    icon={PlusIcon}
                    label={m.list_new()}
                    onClick={onNew}
                  />
                ),
              })}
        />
        <FolioBody>
          {rows === undefined ? (
            <HandWaits end={false} />
          ) : rows.length === 0 ? (
            empty
          ) : (
            <ul data-testid={testId.list} {...stylex.props(styles.list)}>
              {rows.map(({ id, name, about, tag, aside }) => (
                <li key={id} data-testid={testId.row}>
                  <HandLine
                    name={name}
                    beside={tag}
                    under={
                      aside === undefined || aside === null
                        ? (about ?? m.editor_descriptionNone())
                        : [aside, ...(about === null ? [] : [about])].join(m.words_and())
                    }
                    {...(linkOf === undefined
                      ? { onOpen: () => onOpen?.(id) }
                      : {
                          link: ({ children, className }) => linkOf(id, children, className),
                        })}
                  />
                </li>
              ))}
            </ul>
          )}
        </FolioBody>
        {foot}
      </FolioSheet>
    </Folio>
  )
}
