import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { ChevronDownIcon } from 'lucide-react'
import { Passage } from '@qualy/ui/passage'
import { Ring, type RingTone } from '@qualy/ui/ring'
import { Strip } from '@qualy/ui/strip'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { UiSlot } from '@qualy/web-runtime'
import { basisOf, descriptionOf } from '../../item/display.ts'
import { questionReadingSlot } from '../../surfaces.ts'
import { useNow } from '../batch/use-now.ts'
import { useWhen } from '@qualy/web-runtime/when'
import type { OwnClaims } from '../claims/own/use-own-claims.ts'
import { windowOf } from '../claims/own/window.ts'
import { points, spanWord } from '../claims/words.ts'
import { fieldsOf, type ItemDto } from '../entry/model.ts'
import { filingHeldOf } from '../entry/refusals.ts'
import { chainNamesOf } from '../entry/standing.ts'
import { heldWord, shareOf } from './figures.ts'
import { filedOn, roomsOf } from './tree.ts'
import * as m from '#messages'

// What one question asks and what is left to be had from it: until when it
// takes claims and how many, how much its groups still have room for, what a
// claim must say, and who looks at it afterwards.

const DAY = 86_400_000
/** as many places as can be told apart in a strip; past them a bar says how full */
const SEATS = 24

const styles = stylex.create({
  root: { display: 'flex', flexDirection: 'column', gap: 22, fontSize: 14, lineHeight: '22px' },
  title: { margin: 0, fontSize: 14, fontWeight: 600 },
  lines: { display: 'flex', flexDirection: 'column', gap: 2, margin: 0 },
  line: { display: 'flex', gap: 12 },
  name: { minWidth: 0, color: tokens.mutedForeground },
  value: {
    flexShrink: 0,
    margin: 0,
    marginInlineStart: 'auto',
    fontWeight: 500,
    fontVariantNumeric: 'tabular-nums',
  },
  soon: { color: tokens.warningForeground },
  held: {
    margin: 0,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  block: { display: 'flex', flexDirection: 'column', gap: 8 },
  rooms: { display: 'flex', flexDirection: 'column', gap: 14 },
  seats: { height: 6, alignItems: 'stretch' },
  gauge: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 10%, transparent)`,
  },
  gaugeFull: { height: '100%', backgroundColor: tokens.foreground },
  room: { fontSize: 13, lineHeight: '18px', color: tokens.mutedForeground },
  told: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    paddingBlockStart: 18,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  toldName: { margin: 0, fontSize: 13, fontWeight: 600 },
  toldSays: {
    margin: 0,
    color: tokens.surfaceMutedForeground,
    whiteSpace: 'pre-line',
    overflowWrap: 'anywhere',
    textWrap: 'var(--q-tidy-wrap)',
  },
  unfold: {
    display: 'flex',
    width: '100%',
    minHeight: 44,
    alignItems: 'center',
    marginBlockStart: -6,
    marginBlockEnd: -14,
    padding: 0,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontWeight: 500,
    textAlign: 'start',
  },
  glyph: {
    width: 17,
    height: 17,
    marginInlineStart: 'auto',
    color: tokens.mutedForeground,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  turned: { transform: 'rotate(180deg)' },
  steps: {
    display: 'flex',
    flexDirection: 'column',
    gap: 7,
    margin: 0,
    marginBlockStart: 4,
    padding: 0,
    listStyle: 'none',
  },
  step: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    color: tokens.surfaceMutedForeground,
  },
})

function Told({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section {...stylex.props(styles.told)}>
      <h4 {...stylex.props(styles.toldName)}>{name}</h4>
      {children}
    </section>
  )
}

const told = (part: { readonly name: string; readonly children: ReactNode }) => <Told {...part} />

function Steps({ name, steps }: { name: string; steps: readonly (string | null)[] }) {
  if (steps.length === 0) return null
  return (
    <Told name={name}>
      <ol {...stylex.props(styles.steps)}>
        {steps.map((label, index) => (
          <li key={index} {...stylex.props(styles.step)}>
            <Ring
              size={18}
              pieces={steps.map((_, at): RingTone => (at === index ? 'ink' : 'ahead'))}
            />
            {label ?? m.entry_flowStep({ n: index + 1 })}
          </li>
        ))}
      </ol>
    </Told>
  )
}

export function ItemNeeds({
  own,
  item,
  folded = false,
}: {
  own: OwnClaims
  item: ItemDto
  /** what a claim must say is a press away: on a phone it would push the claims out of sight */
  folded?: boolean
}) {
  const [open, setOpen] = useState(false)
  const now = useNow()
  const when = useWhen()
  const listed = useList()
  const files = filedOn(item)
  const window = windowOf(own.stages, item.id)
  const gate = own.gates.get(item.id)?.create
  const round = { status: own.batch.status, phaseName: own.batch.currentPhaseName }
  const used = own.claims.filter(
    (claim) => claim.item.id === item.id && claim.state !== 'gone',
  ).length
  const required = fieldsOf(item.currentRevision?.formConfig).filter(
    (field) => field.required === true,
  )
  const description = descriptionOf(item.currentRevision?.displayConfig)
  const basis = basisOf(item.currentRevision?.displayConfig)
  const chain = chainNamesOf(item)
  const line = (name: string, value: string, soon = false) => (
    <div {...stylex.props(styles.line)}>
      <dt {...stylex.props(styles.name)}>{name}</dt>
      <dd {...stylex.props(styles.value, soon && styles.soon)}>{value}</dd>
    </div>
  )
  // the timetable has it open, but not to this person or not now
  const held =
    files && window.kind === 'open' && gate?.state === 'blocked'
      ? filingHeldOf(gate.reason, round)
      : null
  const rules = (
    <>
      {files && required.length > 0 && (
        <Told name={m.claims_factRequired()}>
          <p {...stylex.props(styles.toldSays)}>{listed(required.map((field) => field.label))}</p>
        </Told>
      )}
      {description !== null && (
        <Told name={m.entries_description()}>
          <p {...stylex.props(styles.toldSays)}>{description}</p>
        </Told>
      )}
      {basis !== null && (
        <Told name={m.entry_basis()}>
          <div data-testid="item-basis" {...stylex.props(styles.toldSays)}>
            <Passage text={basis} />
          </div>
        </Told>
      )}
      <UiSlot
        token={questionReadingSlot}
        context={{ batchId: own.batch.id, itemId: item.id, part: told }}
      />
      {files && <Steps name={m.mine_steps()} steps={chain.normal} />}
      {files && <Steps name={m.mine_stepsAppeal()} steps={chain.escalation} />}
      {item.status === 'voided' && (item.voidReason ?? '').trim() !== '' && (
        <Told name={m.entries_voidReason()}>
          <p {...stylex.props(styles.toldSays)}>{item.voidReason}</p>
        </Told>
      )}
    </>
  )
  return (
    <div data-testid="item-needs" {...stylex.props(styles.root)}>
      {!folded && (
        <h3 {...stylex.props(styles.title)}>{(files ? m.mine_needs : m.mine_about)()}</h3>
      )}
      {files && (
        <dl {...stylex.props(styles.lines)}>
          {window.kind === 'over' ? (
            line(m.mine_closes(), m.mine_closed())
          ) : (
            <>
              {window.kind === 'ahead' &&
                window.from !== null &&
                line(m.mine_opens(), when.moment(window.from))}
              {line(
                m.mine_closes(),
                window.until === null ? m.mine_closesUnset() : when.until(window.until),
              )}
              {window.kind === 'open' &&
                window.until !== null &&
                line(m.claims_factLeft(), spanWord(window.until - now), window.until - now < DAY)}
            </>
          )}
        </dl>
      )}
      {held !== null && (
        <p data-testid="item-held" {...stylex.props(styles.held)}>
          {held.message(held.values === undefined ? undefined : { ...held.values })}
        </p>
      )}
      {!files && item.status === 'active' && (
        <p {...stylex.props(styles.held)}>{m.mine_byOffice()}</p>
      )}
      {files && (
        <div {...stylex.props(styles.block)}>
          <dl {...stylex.props(styles.lines)}>
            {line(
              m.mine_count(),
              item.maxEntries === null
                ? m.mine_countUnlimited({ used })
                : m.claims_place({ at: used, of: item.maxEntries }),
            )}
          </dl>
          {item.maxEntries !== null &&
            (item.maxEntries <= SEATS ? (
              <Strip
                xstyle={styles.seats}
                pieces={Array.from({ length: item.maxEntries }, (_, seat) => ({
                  tone: seat < used ? ('ink' as const) : ('ahead' as const),
                }))}
              />
            ) : (
              <div aria-hidden {...stylex.props(styles.gauge)}>
                <div
                  {...stylex.props(styles.gaugeFull)}
                  style={{ width: `${String(Math.min(100, (used / item.maxEntries) * 100))}%` }}
                />
              </div>
            ))}
        </div>
      )}
      <div {...stylex.props(styles.rooms)}>
        {roomsOf(item, own.groups, own.standing).map((room) => {
          const share = shareOf(room.got, room.cap)
          return (
            <div key={room.id} data-room={room.id} {...stylex.props(styles.block)}>
              <dl {...stylex.props(styles.lines)}>
                {line(room.name, heldWord(room.got, room.cap) ?? '–')}
              </dl>
              {share !== undefined && (
                <div aria-hidden {...stylex.props(styles.gauge)}>
                  <div
                    {...stylex.props(styles.gaugeFull)}
                    style={{ width: `${String(Math.max(0, Math.min(1, share)) * 100)}%` }}
                  />
                </div>
              )}
              <div {...stylex.props(styles.room)}>
                {room.cap === null
                  ? m.mine_noLimit()
                  : Number(room.cap) === 0
                    ? m.mine_worthlessSays()
                    : share !== undefined && share >= 1
                      ? files
                        ? m.mine_roomFull()
                        : m.mine_roomFullQuiet()
                      : m.mine_roomLeft({
                          left: points(Number(room.cap) - Number(room.got ?? 0)),
                        })}
              </div>
            </div>
          )
        })}
      </div>
      {folded && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          {...stylex.props(styles.unfold)}
        >
          {(files ? m.mine_needs : m.mine_about)()}
          <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph, open && styles.turned)} />
        </button>
      )}
      {(!folded || open) && rules}
    </div>
  )
}
