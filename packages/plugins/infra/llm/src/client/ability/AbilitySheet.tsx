import * as stylex from '@stylexjs/stylex'
import { FileTextIcon, MessageSquareTextIcon, ShieldCheckIcon, UserRoundIcon } from 'lucide-react'
import {
  AsidePart,
  FactList,
  FolioAside,
  FolioBody,
  FolioNote,
  FolioPart,
  FolioSplit,
} from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { OutlineLegend, Words } from '@qualy/ui/outline'
import { Tag } from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink } from '@qualy/web-runtime'
import { useWhen } from '@qualy/web-runtime/when'
import { Shares } from '@qualy/web-table/shares'
import type { CapabilityState, ProviderView, ReachView, UseView } from '../../api.ts'
import { Days, Figures } from '../overview/Figures.tsx'
import { modelFacts } from '../facts.ts'
import { type Stage, waitsFor } from '../stage.ts'
import { abilityUpdate } from '../update-words.ts'
import * as m from '#messages'

// One ability by itself: what it reads, what it may do and how that is taken
// back, and who the material goes to. Beside it how much it is used, whom it
// is open to, and what was confirmed for it.

const styles = stylex.create({
  says: {
    margin: 0,
    fontSize: 14.5,
    lineHeight: '25px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  reads: { margin: 0, padding: 0, listStyle: 'none' },
  read: {
    display: 'flex',
    minHeight: 46,
    alignItems: 'center',
    gap: 14,
    paddingBlock: 8,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  readName: { minWidth: 0, flexGrow: 1 },
  glyph: { width: 17, height: 17, flexShrink: 0, strokeWidth: 1.6, color: tokens.mutedForeground },
  tags: { display: 'inline-flex', flexShrink: 0, gap: 6 },
  fresh: {
    paddingInline: 7,
    borderRadius: 6,
    fontSize: 12,
    lineHeight: '21px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 18%, transparent)`,
  },
  // ---- what it may do ----
  table: { width: '100%', borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed' },
  head: {
    height: 34,
    padding: 0,
    paddingInlineEnd: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 12.5,
    fontWeight: 400,
    textAlign: 'start',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  what: { width: '27%' },
  asks: { width: '25%' },
  reach: { width: '17%' },
  cell: {
    paddingBlock: 12,
    paddingInlineStart: 0,
    paddingInlineEnd: 12,
    borderBlockEndWidth: { default: 1, ':is(tr:last-child > *)': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    verticalAlign: 'top',
    fontSize: 13.5,
    lineHeight: '21px',
    color: tokens.surfaceMutedForeground,
  },
  name: { fontSize: 14, fontWeight: 600, color: tokens.foreground },
  every: { color: tokens.foreground },
  quiet: { color: tokens.mutedForeground },
  wide: { display: { default: 'table', [breakpoints.phone]: 'none' } },
  hand: { display: { default: 'none', [breakpoints.phone]: 'block' } },
  act: {
    paddingBlock: 12,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  actTop: { display: 'flex', alignItems: 'baseline', gap: 12 },
  actName: { minWidth: 0, flexGrow: 1, fontSize: 15, fontWeight: 600 },
  actAsks: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  actUnder: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 14,
    marginBlockStart: 2,
    fontSize: 13.5,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  // ---- before one that reads about people is opened ----
  todo: { display: 'grid', gap: 10, margin: 0, padding: 0, listStyle: 'none' },
  one: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 10,
    color: tokens.surfaceMutedForeground,
  },
  oneGlyph: { marginBlockStart: 3 },
})

function Fresh() {
  return <span {...stylex.props(styles.fresh)}>{m.tag_new()}</span>
}

function Operations({ ability }: { ability: CapabilityState }) {
  const { operations, added } = ability
  const asks = (always: boolean) => (always ? m.op_always() : m.op_session())
  const reaches = (reach: 'own' | 'shared') => (reach === 'shared' ? m.op_shared() : m.op_own())
  // one it has only just come to have is told apart, and only while it is to be confirmed
  const fresh = (key: string) => ability.enabled && added.includes(key)
  return (
    <>
      <table data-testid="ai-operations" {...stylex.props(styles.table, styles.wide)}>
        <thead>
          <tr>
            <th scope="col" {...stylex.props(styles.head, styles.what)}>
              {m.op_what()}
            </th>
            <th scope="col" {...stylex.props(styles.head, styles.asks)}>
              {m.op_asks()}
            </th>
            <th scope="col" {...stylex.props(styles.head, styles.reach)}>
              {m.op_reach()}
            </th>
            <th scope="col" {...stylex.props(styles.head)}>
              {m.op_undo()}
            </th>
          </tr>
        </thead>
        <tbody>
          {operations.map(({ key, label, always, reach, undo }) => (
            <tr key={key}>
              <td {...stylex.props(styles.cell, styles.name)}>
                {label} {fresh(key) && <Fresh />}
              </td>
              <td {...stylex.props(styles.cell, always && styles.every)}>{asks(always)}</td>
              <td {...stylex.props(styles.cell)}>{reaches(reach)}</td>
              <td {...stylex.props(styles.cell, undo === null && styles.quiet)}>
                {undo ?? m.op_final()}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div {...stylex.props(styles.hand)}>
        {operations.map(({ key, label, always, reach, undo }) => (
          <div key={key} {...stylex.props(styles.act)}>
            <div {...stylex.props(styles.actTop)}>
              <span {...stylex.props(styles.actName)}>
                {label} {fresh(key) && <Fresh />}
              </span>
              <span {...stylex.props(styles.actAsks)}>{asks(always)}</span>
            </div>
            <div {...stylex.props(styles.actUnder)}>
              <span>{reaches(reach)}</span>
              <span>{undo ?? m.op_final()}</span>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

export function AbilitySheet({
  ability,
  stage,
  providers,
  use,
  reach,
  onReview,
  onTerms,
}: {
  ability: CapabilityState
  stage: Stage
  /** the ones it goes to */
  providers: readonly ProviderView[]
  /** missing while it is counted, null where it could not be */
  use: UseView | undefined | null
  reach: readonly ReachView[] | undefined | null
  onReview: () => void
  /** what was confirmed for it, as it was shown */
  onTerms: () => void
}) {
  const when = useWhen()
  const { code, enabled, available, confirmed, operations, data, unattended } = ability
  const waits = stage === 'on' ? waitsFor(ability) : null
  const paused = stage === 'on' && ability.state === 'paused'
  const own = use?.capabilities.find((one) => one.code === code)
  const open = reach?.find((one) => one.code === code)
  const times = own?.days.reduce((all, one) => all + one, 0)
  const personal = data.some((one) => one.personal)
  // it is told of one that is open, and of one that was used before it was closed
  const used = use !== null && (enabled || (times ?? 0) > 0)
  const done = own?.operations.filter(({ count }) => count > 0) ?? []
  return (
    <FolioSplit>
      <FolioBody data-testid="ai-ability">
        {(paused || waits !== null) && (
          <FolioNote
            due
            data-testid="ai-ability-paused"
            {...(waits !== null
              ? {
                  act: (
                    <button type="button" onClick={onReview} {...stylex.props(linkStyles.link)}>
                      {m.told_review()}
                    </button>
                  ),
                }
              : {})}
          >
            {available ? abilityUpdate(ability) : m.told_abilityUnavailable()}
          </FolioNote>
        )}
        {!enabled && !available && <FolioNote due>{m.told_abilityUnconfigured()}</FolioNote>}
        <FolioPart>
          <p {...stylex.props(styles.says)}>{ability.purpose}</p>
        </FolioPart>
        <FolioPart name={m.ability_reads()}>
          <ul {...stylex.props(styles.reads)}>
            {data.map(({ key, label, personal: about }) => (
              <li key={key} {...stylex.props(styles.read)}>
                {about ? (
                  <UserRoundIcon aria-hidden {...stylex.props(styles.glyph)} />
                ) : (
                  <FileTextIcon aria-hidden {...stylex.props(styles.glyph)} />
                )}
                <span {...stylex.props(styles.readName)}>{label}</span>
                <span {...stylex.props(styles.tags)}>
                  {about && <Tag>{m.tag_personal()}</Tag>}
                  {ability.enabled && ability.added.includes(key) && <Fresh />}
                </span>
              </li>
            ))}
          </ul>
        </FolioPart>
        {unattended === undefined ? (
          <FolioPart ruled name={m.ability_does()} note={m.ability_doesNote()}>
            {operations.length === 0 ? (
              <span {...stylex.props(styles.quiet)}>{m.ability_doesNothing()}</span>
            ) : (
              <Operations ability={ability} />
            )}
          </FolioPart>
        ) : (
          <FolioPart ruled name={m.runs_title()}>
            <FactList
              of={[
                [m.runs_when(), m.runs_background()],
                unattended.basis !== null && [m.runs_basis(), unattended.basis],
                [m.ability_does(), m.ability_doesNothing()],
              ]}
            />
          </FolioPart>
        )}
        <FolioPart ruled last name={m.processing_title()}>
          {providers.length === 0 ? (
            <span {...stylex.props(styles.quiet)}>{m.processing_none()}</span>
          ) : (
            providers.map((provider) => (
              <FactList
                key={`${provider.provider} ${provider.regionId}`}
                of={[
                  [m.processing_who(), provider.name],
                  [m.processing_region(), provider.region],
                  ...modelFacts(provider.models),
                ]}
              />
            ))
          )}
        </FolioPart>
      </FolioBody>
      <FolioAside label={m.ability_about()}>
        {used && (
          <AsidePart first name={m.use_title()}>
            <Figures
              of={[
                { what: m.use_times(), unit: m.unit_times(), many: times },
                ...(own?.people === null
                  ? []
                  : [{ what: m.use_people(), unit: m.unit_people(), many: own?.people }]),
              ]}
            />
            <Days height={44} starts={use?.starts} days={own?.days} />
          </AsidePart>
        )}
        {used && done.length > 0 && (
          <AsidePart name={m.use_done()}>
            <Shares
              of={operations.flatMap(({ id, label }) => {
                const count = done.find((one) => one.id === id)?.count
                return count === undefined ? [] : [{ key: id, name: label, many: count }]
              })}
            />
          </AsidePart>
        )}
        {reach !== null && unattended === undefined && (
          <AsidePart
            {...(used ? {} : { first: true })}
            name={
              open === undefined ? (
                <Words w={104} h={11} />
              ) : open.everyone ? (
                m.reach_everyone()
              ) : (
                m.reach_title({ count: open.people })
              )
            }
            tools={
              <PageLink
                page="rbac/roles"
                unavailable={null}
                className={stylex.props(linkStyles.link).className}
              >
                {m.reach_roles()}
              </PageLink>
            }
          >
            {open === undefined ? (
              <OutlineLegend names={2} />
            ) : open.everyone ? null : (
              <Shares
                whole={open.people}
                of={open.roles.map(({ id, name, people }) => ({ key: id, name, many: people }))}
              />
            )}
          </AsidePart>
        )}
        {personal && !enabled && (
          <AsidePart name={m.before_title()}>
            <ul {...stylex.props(styles.todo)}>
              <li {...stylex.props(styles.one)}>
                <ShieldCheckIcon aria-hidden {...stylex.props(styles.glyph, styles.oneGlyph)} />
                {m.before_review()}
              </li>
              <li {...stylex.props(styles.one)}>
                <MessageSquareTextIcon
                  aria-hidden
                  {...stylex.props(styles.glyph, styles.oneGlyph)}
                />
                {m.before_tell()}
              </li>
            </ul>
          </AsidePart>
        )}
        {confirmed !== null && (
          <AsidePart
            name={m.terms_title()}
            tools={
              <button type="button" onClick={onTerms} {...stylex.props(linkStyles.link)}>
                {m.terms_view()}
              </button>
            }
          >
            <FactList
              of={[
                [m.agreed_at(), when.day(Date.parse(confirmed.at))],
                [m.agreed_by(), confirmed.by.displayName],
              ]}
            />
          </AsidePart>
        )}
      </FolioAside>
    </FolioSplit>
  )
}
