import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import { useList } from '@qualy/web-i18n'
import { Checkbox } from '@qualy/ui/checkbox'
import { SearchField } from '@qualy/ui/search-field'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PublicationAudience, PublicationDetail } from '../../api.ts'
import { levelName } from '../words.ts'
import { lines } from './lines.ts'
import * as m from '#messages'

// In which of their units people are told their place, and what tells people
// of one total apart.

const styles = stylex.create({
  find: { marginBlock: '8px 4px' },
  glyph: { width: 14, height: 14 },
  over: { display: 'flex', alignItems: 'baseline', gap: 10, marginBlockStart: 14 },
  ties: { display: 'flex', flexWrap: 'wrap', gap: 7, marginBlockStart: 8 },
  tie: {
    display: 'inline-flex',
    minHeight: { default: 32, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 7,
    paddingInline: 12,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 8,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    textAlign: 'start',
    backgroundColor: { default: tokens.surface, ':hover': tokens.surfaceInset },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  inside: { color: tokens.mutedForeground },
  tieOn: {
    paddingInlineStart: 7,
    borderColor: tokens.foreground,
    backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted },
  },
  at: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    fontSize: 12,
    lineHeight: '18px',
    fontWeight: 600,
    textAlign: 'center',
    color: tokens.background,
    backgroundColor: tokens.foreground,
  },
})

/** past this many kinds they are found by name */
const FINDS = 8

export function RanksFold({
  publication,
  audience,
  tied,
  onChange,
}: {
  publication: PublicationDetail
  audience: PublicationAudience
  /** how many share a place as it is decided now; null while that is not known */
  tied: number | null
  onChange: (change: Partial<PublicationAudience>) => void
}) {
  const listed = useList()
  const [words, setWords] = useState('')
  const { levels, groups } = publication
  const sought = words.trim().toLocaleLowerCase()
  const shown = levels.filter(({ id }) =>
    levelName(levels, id).toLocaleLowerCase().includes(sought),
  )
  const { ranks, ties } = audience
  // kinds with the very same people in them are told once, by the narrowest
  const same = levels.flatMap(({ id, same: others }) =>
    others.length === 0
      ? []
      : [m.ranks_same({ kinds: listed(others), kind: levelName(levels, id) })],
  )
  return (
    <div>
      <span {...stylex.props(lines.label)}>{m.ranks_scope()}</span>
      {levels.length > FINDS && (
        <SearchField
          aria-label={m.ranks_find()}
          placeholder={m.level_count({ count: levels.length })}
          lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
          input={{ value: words, onChange: (event) => setWords(event.currentTarget.value) }}
          xstyle={styles.find}
        />
      )}
      <div
        role="group"
        aria-label={m.ranks_scope()}
        {...stylex.props(lines.list, levels.length > FINDS && lines.long)}
      >
        {shown.map(({ id, units, least, most }) => {
          const on = ranks.includes(id)
          return (
            <label key={id} data-level={id} {...stylex.props(lines.line)}>
              <Checkbox
                checked={on}
                // that no places are told at all is said in the part above this one
                disabled={on && ranks.length === 1}
                onCheckedChange={() =>
                  onChange({
                    // the narrowest first, as the units themselves are
                    ranks: levels
                      .map((level) => level.id)
                      .filter((level) => (level === id ? !on : ranks.includes(level))),
                  })
                }
              />
              <span {...stylex.props(lines.words)}>{levelName(levels, id)}</span>
              <span {...stylex.props(lines.about)}>
                {units === 1
                  ? m.units_people({ count: most })
                  : least === most
                    ? m.ranks_unitsOf({ units, people: most })
                    : m.ranks_units({ units, least, most })}
              </span>
            </label>
          )
        })}
      </div>
      {same.map((says) => (
        <p key={says} {...stylex.props(lines.note)}>
          {says}
        </p>
      ))}
      {groups.length > 0 && (
        <>
          <div {...stylex.props(styles.over)}>
            <span {...stylex.props(lines.label)}>{m.set_ties()}</span>
            {tied !== null && (
              <span {...stylex.props(lines.about)}>
                {tied === 0 ? m.check_tiesNone() : m.ranks_tied({ people: tied })}
              </span>
            )}
          </div>
          <div role="group" aria-label={m.set_ties()} {...stylex.props(styles.ties)}>
            {groups.map(({ id, name, inside }) => {
              const at = ties.indexOf(id)
              const on = at !== -1
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    onChange({ ties: on ? ties.filter((one) => one !== id) : [...ties, id] })
                  }
                  {...stylex.props(styles.tie, on && styles.tieOn)}
                >
                  {on && <span {...stylex.props(styles.at)}>{at + 1}</span>}
                  <span>
                    {inside.length > 0 && (
                      <span {...stylex.props(styles.inside)}>{`${inside.join(' / ')} / `}</span>
                    )}
                    {name}
                  </span>
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
