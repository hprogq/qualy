import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ordered } from '../../../audience.ts'
import type { PublicationAudience, PublicationDetail, PublicationStage } from '../../api.ts'
import type { PaperPart } from '../../paper/mark.ts'
import { useWindowWords } from '../../words.ts'
import type { ManageAt } from '../place.ts'
import { useRanksWord, wayOf, withinWord } from '../words.ts'
import { type Editing, same, type Settings, wayTo } from './edited.ts'
import { Fold } from './Fold.tsx'
import { ListFold } from './ListFold.tsx'
import type { Somebody } from './use-anybody.ts'
import { type Device, PreviewPane } from './PreviewPane.tsx'
import { RanksFold } from './RanksFold.tsx'
import { TimeFold } from './TimeFold.tsx'
import { WayFold } from './WayFold.tsx'
import { WordsFold } from './WordsFold.tsx'
import * as m from '#messages'

// What people see of a publication and when, part by part, with the page it
// makes beside it. On a phone the page is a press away instead.

const styles = stylex.create({
  tab: { display: 'flex', minHeight: 0, flexGrow: 1 },
  form: {
    boxSizing: 'border-box',
    display: 'flex',
    width: 384,
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    borderInlineEndWidth: 1,
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.divider,
  },
  parts: {
    minHeight: 0,
    flexGrow: 1,
    flexBasis: 0,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    // its room is there before it is: nothing is squeezed as a part is opened
    scrollbarGutter: 'stable',
    paddingBlock: '6px 20px',
    paddingInline: '36px 18px',
  },
  partsPhone: { paddingBlock: '4px 24px', paddingInline: 16 },
  foot: {
    display: 'flex',
    minHeight: 60,
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    paddingBlock: 10,
    paddingInline: '36px 26px',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  said: { flexGrow: 1, fontSize: 13, color: tokens.mutedForeground },
  unsaved: { color: tokens.warningForeground },
})

const PARTS = ['way', 'ranks', 'list', 'time', 'words'] as const
type Part = (typeof PARTS)[number]
const MARK: Readonly<Record<Part, PaperPart | null>> = {
  way: null,
  ranks: 'own',
  list: 'list',
  time: 'time',
  words: 'head',
}

/** nothing is open, which is not the same as nothing having been said */
const NONE = 'none'

export function SettingsTab({
  publication,
  stages,
  editing,
  tied,
  at,
  person,
  device,
  onPerson,
  onDevice,
  onWhole,
  compact,
}: {
  publication: PublicationDetail
  stages: readonly PublicationStage[]
  editing: Editing
  /** how many share a place as it is saved; null while that is not known */
  tied: number | null
  at: ManageAt
  person: Somebody | null
  device: Device
  onPerson: (person: Somebody) => void
  onDevice: (device: Device) => void
  onWhole: () => void
  compact: boolean
}) {
  const ranksOf = useRanksWord()
  const windowOf = useWindowWords()
  const { settings, saved, unsaved, complete, saving } = editing
  if (settings === null || saved === null) return null
  const { audience, timing, name } = settings
  const { levels, state } = publication
  const change = (by: Partial<PublicationAudience>) =>
    editing.put({ audience: ordered({ ...audience, ...by }) })
  // as many of them as somebody opened; the one opened last is what the page beside it points at
  const open = at.part === '' ? ['way'] : at.part.split(',')
  const isOpen = (key: Part) => open.includes(key)
  const turn = (key: Part) => {
    const next = isOpen(key) ? open.filter((one) => one !== key) : [...open, key]
    const kept = next.filter((one) => one !== NONE)
    at.go({ part: kept.length === 0 ? NONE : kept.join(',') === 'way' ? '' : kept.join(',') })
  }
  const stage = timing.kind === 'stage' ? stages.find(({ id }) => id === timing.stageId) : undefined
  const parts: { readonly key: Part; readonly name: string; readonly says: string }[] = [
    { key: 'way', name: m.fold_way(), says: isOpen('way') ? m.fold_wayAlways() : wayOf(audience) },
    ...(audience.ranks.length === 0
      ? []
      : [{ key: 'ranks' as const, name: m.level_title(), says: ranksOf(audience, levels) }]),
    ...(audience.others === 'none'
      ? []
      : [
          {
            key: 'list' as const,
            name: m.tab_people(),
            says: m.list_visible({ whom: withinWord(audience, levels) }),
          },
        ]),
    // one that has ended was on show when it was
    ...(state === 'ended'
      ? []
      : [
          {
            key: 'time' as const,
            name: m.fact_window(),
            says:
              timing.kind === 'stage'
                ? stage === undefined
                  ? m.window_stageGone()
                  : m.fold_timeStage({ stage: stage.name })
                : windowOf({
                    state,
                    opensAt: timing.opensAt,
                    closesAt: timing.closesAt,
                    timing,
                    stage: null,
                    confirmedAt: publication.confirmedAt,
                  }),
          },
        ]),
    { key: 'words', name: m.fold_words(), says: name },
  ]
  const held: Record<Part, () => React.ReactNode> = {
    way: () => (
      <WayFold
        audience={audience}
        onChoose={(way) =>
          editing.put({
            audience: wayTo(audience, way, {
              levels: levels.map(({ id }) => id),
              saved: saved.audience,
            }),
          })
        }
      />
    ),
    ranks: () => (
      <RanksFold
        publication={publication}
        audience={audience}
        tied={same(audience.ties, saved.audience.ties) ? tied : null}
        onChange={change}
      />
    ),
    list: () => (
      <ListFold publication={publication} audience={audience} touch={compact} onChange={change} />
    ),
    time: () => (
      <TimeFold
        publication={publication}
        timing={timing}
        stages={stages}
        touch={compact}
        onChange={(next) => editing.put({ timing: next })}
      />
    ),
    words: () => (
      <WordsFold settings={settings} onChange={(by: Partial<Settings>) => editing.put(by)} />
    ),
  }
  const here = parts.findLast(({ key }) => key === open.at(-1))?.key
  const folds = parts.map(({ key, name: title, says }, index) => (
    <Fold
      key={key}
      name={title}
      says={isOpen(key) && key !== 'way' ? '' : says}
      open={isOpen(key)}
      first={index === 0}
      onTurn={() => turn(key)}
    >
      {held[key]()}
    </Fold>
  ))
  if (compact)
    return (
      <div
        role="tabpanel"
        aria-label={m.tab_settings()}
        data-testid="publication-settings"
        {...stylex.props(styles.partsPhone)}
      >
        {folds}
      </div>
    )
  return (
    <div role="tabpanel" aria-label={m.tab_settings()} {...stylex.props(styles.tab)}>
      <div data-testid="publication-settings" {...stylex.props(styles.form)}>
        <div {...stylex.props(styles.parts)}>{folds}</div>
        <div {...stylex.props(styles.foot)}>
          <span role="status" {...stylex.props(styles.said, unsaved && styles.unsaved)}>
            {unsaved ? m.set_unsaved() : state === 'open' ? m.set_atOnce() : ''}
          </span>
          <Button variant="outline" disabled={!unsaved || saving} onClick={editing.drop}>
            {m.set_discard()}
          </Button>
          <Button
            data-testid="publication-save"
            disabled={!unsaved || !complete || saving}
            onClick={editing.save}
          >
            {m.set_save()}
          </Button>
        </div>
      </div>
      <PreviewPane
        publication={publication}
        settings={settings}
        stages={stages}
        person={person}
        device={device}
        mark={here === undefined ? null : MARK[here]}
        onPerson={onPerson}
        onDevice={onDevice}
        onWhole={onWhole}
      />
    </div>
  )
}
