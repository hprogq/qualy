import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon } from 'lucide-react'
import { RailJoin } from '@qualy/ui/rail'
import type { Setup } from '../setup.ts'
import { useVersionPages } from './use-version-pages.tsx'
import { styles } from './version-styles.ts'
import * as m from '#messages'

// What the question was: what is changed and not saved yet first, then every
// version that was saved, each by what it changed about the one before, why,
// and what became of the claims there were.
//
// A version is put back as a change like any other: it is read over on the
// pages of the question, and is its next version once somebody saves it.

export type VersionRow = ReturnType<typeof useVersionPages>['rows'][number]

/** one of them in the list of all: a station of the line they stand on */
export function VersionLine({
  row: { key, name, says, at, tone },
  chosen,
  last,
  onLook,
}: {
  row: VersionRow
  chosen: boolean
  last: boolean
  onLook: () => void
}) {
  return (
    <li data-enters="" {...stylex.props(styles.item, chosen && styles.chosen)}>
      {chosen && <RailJoin />}
      <button
        type="button"
        data-testid="version"
        data-version={key}
        aria-current={chosen || undefined}
        onClick={onLook}
        {...stylex.props(styles.row, chosen && styles.chosen)}
      >
        <span
          aria-hidden
          {...stylex.props(
            styles.dot,
            tone === 'live' && styles.live,
            tone === 'unkept' && styles.unkept,
          )}
        >
          {tone === 'live' && <CheckIcon {...stylex.props(styles.tick)} />}
        </span>
        {!last && <span aria-hidden {...stylex.props(styles.line)} />}
        <span {...stylex.props(styles.words)}>
          <span {...stylex.props(styles.name)}>{name}</span>
          <span {...stylex.props(styles.says)}>{says}</span>
        </span>
        <span {...stylex.props(styles.at)}>{at}</span>
      </button>
    </li>
  )
}

export function VersionsPage({ setup }: { setup: Setup }) {
  const [looked, setLooked] = useState<string | null>(null)
  const { rows, viewOf, none, asks, older } = useVersionPages(setup)
  const at = rows.find(({ key }) => key === looked)?.key ?? rows[0]?.key
  /** what it was looked at for is gone, or has become the change at the top */
  const toTop = () => setLooked(null)
  if (none !== null) return none
  return (
    <div data-testid="versions-page" {...stylex.props(styles.page)}>
      <div {...stylex.props(styles.halves)}>
        <div {...stylex.props(styles.list)}>
          <ol aria-label={m.items_versions()} {...stylex.props(styles.lines)}>
            {rows.map((row, index) => (
              <VersionLine
                key={row.key}
                row={row}
                chosen={row.key === at}
                last={index === rows.length - 1}
                onLook={() => setLooked(row.key)}
              />
            ))}
          </ol>
          {older !== false && <div {...stylex.props(styles.older)}>{older}</div>}
        </div>
        <div key={at} data-testid="version-view" {...stylex.props(styles.view)}>
          {at !== undefined && viewOf(at, toTop)}
        </div>
      </div>
      {asks(toTop)}
    </div>
  )
}
