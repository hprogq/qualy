import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, ListTreeIcon, PanelLeftCloseIcon, PanelLeftOpenIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { AtWidth } from '@qualy/ui/at-width'
import { setLayoutPreference, useLayoutPreference } from '@qualy/ui/layout-preferences'
import { SearchField } from '@qualy/ui/screen'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { Spinner } from '@qualy/ui/spinner'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layoutPreferenceRoot } from '@qualy/ui/theme/layout-preference.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useHydrating } from '@qualy/web-runtime'
import * as m from '#messages'
import {
  ROSTER_WAITING,
  type RosterView,
  type RosterWaiting,
  useRosterSearch,
} from '../../roster/roster-view.ts'
import { rosterStyles } from '../roster-presentation.ts'
import { TWO_COLUMNS } from './widths.ts'

/**
 * A select cannot hold the empty string as a value, so "no narrowing" needs
 * a word of its own, one that none of these selects' choices uses.
 */
const ALL = 'all'

const WAITING_WORDS: Record<RosterWaiting, () => string> = {
  inReview: m.roster_waitingInReview,
  toSupplement: m.roster_waitingToSupplement,
  reconsidering: m.roster_waitingReconsidering,
  toRevise: m.roster_waitingToRevise,
  blocked: m.roster_waitingBlocked,
}

const styles = stylex.create({
  // Which units the list is of, as one control in the toolbar: where the
  // tree is folded away it says the unit and brings the tree back; where
  // there is no room for a tree it opens it in a sheet. Shaped like the
  // choices beside it, so the toolbar reads as one row of questions.
  unitSwitch: {
    display: 'inline-flex',
    height: 36,
    maxWidth: { default: '16rem', [breakpoints.tablet]: '12rem', [breakpoints.phone]: 'none' },
    width: { default: 'auto', [breakpoints.phone]: '100%' },
    // it says which units the list is of, so it keeps its words while the
    // choices beside it, which have room to spare, give way first; a long
    // unit's name is held to a width the row can always spare
    flexShrink: 0,
    minWidth: 0,
    alignItems: 'center',
    gap: 8,
    paddingInline: 12,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: tokens.radiusMd,
    backgroundColor: {
      default: tokens.input,
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 50%, ${tokens.input})`,
    },
    fontFamily: 'inherit',
    fontSize: 14,
    textAlign: 'start',
    color: 'inherit',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  unitSwitchName: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  treeToggle: {
    paddingInline: {
      default: 0,
      [stylex.when.ancestor(
        '[data-ui-folded~="assessment-roster-tree-folded"]',
        layoutPreferenceRoot,
      )]: 12,
    },
    justifyContent: {
      default: 'center',
      [stylex.when.ancestor(
        '[data-ui-folded~="assessment-roster-tree-folded"]',
        layoutPreferenceRoot,
      )]: 'flex-start',
    },
  },
  treeOpenMark: {
    display: {
      default: 'block',
      [stylex.when.ancestor(
        '[data-ui-folded~="assessment-roster-tree-folded"]',
        layoutPreferenceRoot,
      )]: 'none',
    },
  },
  treeFoldedMark: {
    display: {
      default: 'none',
      [stylex.when.ancestor(
        '[data-ui-folded~="assessment-roster-tree-folded"]',
        layoutPreferenceRoot,
      )]: 'block',
    },
  },
  unitSwitchIcon: { width: 15, height: 15, flexShrink: 0, color: tokens.mutedForeground },
  busy: { width: 14, height: 14, flexShrink: 0, color: tokens.mutedForeground },
})

/** what the roster is narrowed by, and the order it is read in */
export function RosterToolbar({
  view,
  unitWord,
  offTree,
  busy,
  onView,
  onUnits,
}: {
  view: RosterView
  /** the units the list is of, in a word */
  unitWord: string
  offTree: boolean
  busy: boolean
  onView: (changes: Partial<RosterView>) => void
  /** opens the units where the tree has no room beside the list */
  onUnits: () => void
}) {
  const businessNo = useTerm(authTerms.businessNumber)
  const treeOpen = !useLayoutPreference('assessment-roster-tree-folded')
  const hydrating = useHydrating()
  // the same words, asked the same way, as the list beside an open account
  const search = useRosterSearch(view.q, onView)
  return (
    <div {...stylex.props(rosterStyles.toolbar)}>
      {/* the units as a key that opens them where the tree has no room
            beside the list, and the way to fold the tree where it has */}
      <AtWidth below={TWO_COLUMNS}>
        <button
          type="button"
          data-testid="roster-unit-switch"
          data-unit={view.unit}
          data-off-tree={offTree}
          aria-label={`${m.roster_units()} ${unitWord}`}
          aria-haspopup="dialog"
          {...stylex.props(styles.unitSwitch)}
          onClick={onUnits}
        >
          <ListTreeIcon aria-hidden {...stylex.props(styles.unitSwitchIcon)} />
          <span {...stylex.props(styles.unitSwitchName)}>{unitWord}</span>
          <ChevronRightIcon aria-hidden {...stylex.props(styles.unitSwitchIcon)} />
        </button>
      </AtWidth>
      <AtWidth from={TWO_COLUMNS}>
        {/* folded away, the control still says which units the list is
              of, and brings the tree back */}
        <button
          type="button"
          data-testid="roster-tree-toggle"
          data-open={hydrating ? undefined : treeOpen}
          data-unit={view.unit}
          aria-expanded={hydrating ? undefined : treeOpen}
          disabled={hydrating}
          aria-label={
            hydrating
              ? m.roster_unitsFold()
              : treeOpen
                ? m.roster_treeHide()
                : `${m.roster_treeShow()} ${unitWord}`
          }
          {...stylex.props(styles.unitSwitch, styles.treeToggle, rosterStyles.unitControlWidth)}
          onClick={() => setLayoutPreference('assessment-roster-tree-folded', treeOpen)}
        >
          <PanelLeftCloseIcon
            aria-hidden
            {...stylex.props(styles.unitSwitchIcon, styles.treeOpenMark)}
          />
          <PanelLeftOpenIcon
            aria-hidden
            {...stylex.props(styles.unitSwitchIcon, styles.treeFoldedMark)}
          />
          <span {...stylex.props(styles.unitSwitchName, styles.treeFoldedMark)}>{unitWord}</span>
        </button>
      </AtWidth>
      <SearchField
        name="roster-search"
        value={search.draft}
        onChange={search.setDraft}
        label={m.roster_search({ businessNo })}
        xstyle={rosterStyles.search}
      />
      <Select
        value={view.status === '' ? ALL : view.status}
        onValueChange={(next) =>
          onView({ status: next === ALL ? '' : (next as 'active' | 'excluded') })
        }
      >
        <SelectTrigger
          aria-label={m.roster_statusLabel()}
          data-testid="roster-status"
          xstyle={rosterStyles.choice}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{m.roster_statusAny()}</SelectItem>
          <SelectItem value="active">{m.roster_active()}</SelectItem>
          <SelectItem value="excluded">{m.roster_excluded()}</SelectItem>
        </SelectContent>
      </Select>
      <Select
        value={view.waiting === '' ? ALL : view.waiting}
        onValueChange={(next) =>
          onView({ waiting: next === ALL ? '' : (next as 'any' | RosterWaiting) })
        }
      >
        <SelectTrigger
          aria-label={m.roster_waitingLabel()}
          data-testid="roster-waiting"
          xstyle={rosterStyles.choice}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{m.roster_waitingAny()}</SelectItem>
          <SelectItem value="any">{m.roster_waitingSomething()}</SelectItem>
          {ROSTER_WAITING.map((kind) => (
            <SelectItem key={kind} value={kind}>
              {WAITING_WORDS[kind]()}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={view.sort}
        onValueChange={(next) => onView({ sort: next as RosterView['sort'] })}
      >
        <SelectTrigger
          aria-label={m.roster_sortLabel()}
          data-testid="roster-sort"
          xstyle={rosterStyles.choice}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="unit">{m.roster_sortUnit()}</SelectItem>
          <SelectItem value="name">{m.roster_sortName()}</SelectItem>
          <SelectItem value="business-no">{m.roster_sortBusinessNo({ businessNo })}</SelectItem>
        </SelectContent>
      </Select>
      {busy && (
        <Spinner
          aria-label={commonMessages.state_loading()}
          className={stylex.props(styles.busy).className}
        />
      )}
    </div>
  )
}
