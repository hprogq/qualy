import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, SearchIcon, XIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useLoadFailure } from '@qualy/web-runtime'
import { AsyncSection, Feedback } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { Dialog, DialogContent, DialogTitle } from '@qualy/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { SearchField } from '@qualy/ui/search-field'
import { Sheet, SheetContent, SheetTitle } from '@qualy/ui/sheet'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { OutlineRows } from '@qualy/ui/outline'
import { AddPane } from './AddPane.tsx'
import { AddTree } from './AddTree.tsx'
import { type Adding, useAdding } from './use-adding.ts'
import type { Roster } from './use-roster.ts'
import { UnitsOutline } from '../choosing/PeoplePicker.tsx'
import * as m from '#messages'

// Adding people to a round, in one place whichever way they are found: a unit
// ticked with everybody in it, somebody looked up by name, or a list of
// numbers pasted in. The units stand on the left with how many each still has,
// the people on the right, and what was taken is counted at the foot.

const styles = stylex.create({
  dialog: {
    gap: 0,
    padding: 0,
    height: 'min(700px, calc(100dvh - 48px))',
    overflow: 'hidden',
  },
  sheet: {
    height: '91dvh',
    overflow: 'hidden',
    borderStartStartRadius: 18,
    borderStartEndRadius: 18,
    backgroundColor: tokens.surface,
  },
  head: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    alignItems: 'center',
    columnGap: 12,
    rowGap: 6,
    paddingBlockStart: { default: 18, [breakpoints.phone]: 8 },
    paddingBlockEnd: { default: 16, [breakpoints.phone]: 10 },
    paddingInlineStart: { default: 24, [breakpoints.phone]: layout.pageGutter },
    paddingInlineEnd: { default: 16, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  title: {
    // in the hand it has the first line to itself, with the way out at its end
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
    flexBasis: { default: 'auto', [breakpoints.phone]: 'calc(100% - 60px)' },
    marginInlineEnd: { default: 'auto', [breakpoints.phone]: 0 },
    fontSize: { default: 19, [breakpoints.phone]: 17 },
    lineHeight: '28px',
    fontWeight: 600,
    letterSpacing: '-0.015em',
    whiteSpace: 'nowrap',
  },
  find: {
    width: { default: 340, [breakpoints.phone]: 'auto' },
    flexShrink: 1,
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
    flexBasis: { default: 'auto', [breakpoints.phone]: 200 },
    order: { default: 0, [breakpoints.phone]: 1 },
  },
  glyph: { width: 15, height: 15 },
  kinds: {
    maxWidth: 180,
    height: { default: 36, [breakpoints.phone]: 44 },
    gap: 6,
    fontWeight: 400,
    order: { default: 0, [breakpoints.phone]: 2 },
  },
  kindName: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' },
  chevron: { width: 14, height: 14, flexShrink: 0, color: tokens.mutedForeground },
  window: { gap: 0, padding: 6 },
  kind: {
    display: 'flex',
    minHeight: { default: 36, [breakpoints.phone]: 46 },
    alignItems: 'center',
    gap: 10,
    paddingInline: 10,
    borderRadius: 7,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    cursor: 'pointer',
  },
  kindMany: {
    marginInlineStart: 'auto',
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  close: {
    marginInlineEnd: { default: 0, [breakpoints.phone]: -12 },
    width: { default: 32, [breakpoints.phone]: 44 },
    height: { default: 32, [breakpoints.phone]: 44 },
  },
  halves: { display: 'flex', minHeight: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  units: {
    display: 'flex',
    width: { default: 336, [breakpoints.phone]: '100%' },
    flexShrink: 0,
    minHeight: 0,
    flexDirection: 'column',
    borderInlineEndWidth: { default: 1, [breakpoints.phone]: 0 },
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.border,
    backgroundColor: { default: tokens.background, [breakpoints.phone]: tokens.surface },
  },
  unitHeads: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    flexShrink: 0,
    justifyContent: 'space-between',
    paddingBlockStart: 12,
    paddingBlockEnd: 6,
    paddingInline: 24,
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  tree: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    paddingBlockEnd: 16,
    paddingBlockStart: { default: 0, [breakpoints.phone]: 4 },
    paddingInline: { default: 12, [breakpoints.phone]: 8 },
  },
  people: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    paddingInline: { default: 0, [breakpoints.phone]: 8 },
  },
  foot: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    minHeight: 68,
    boxSizing: 'border-box',
    paddingBlock: {
      default: 12,
      [breakpoints.phone]: '10px max(12px, env(safe-area-inset-bottom))',
    },
    paddingInlineStart: { default: 24, [breakpoints.phone]: layout.pageGutter },
    paddingInlineEnd: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    backgroundColor: tokens.surface,
  },
  told: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 240, [breakpoints.phone]: '100%' },
  },
  line: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 12 },
  many: { fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  where: { fontSize: 13, color: tokens.mutedForeground },
  see: {
    padding: 0,
    fontSize: 13,
    fontWeight: 500,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 4,
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  warn: { fontSize: 13, lineHeight: '19px', color: tokens.warningForeground },
  add: {
    height: { default: 38, [breakpoints.phone]: 46 },
    minWidth: { default: 96, [breakpoints.phone]: '100%' },
  },
  cancel: { height: 38, display: { default: 'inline-flex', [breakpoints.phone]: 'none' } },
})

function Kinds({ adding }: { adding: Adding }) {
  const { types, asked, units, setTypes } = adding
  if (types.length < 2) return null
  const names = types.filter(({ id }) => asked.has(id)).map(({ name }) => name)
  const free = (typeId: string) =>
    units
      .flatMap(({ people }) => people)
      .reduce((sum, one) => (one.userTypeId === typeId ? sum + one.free : sum), 0)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          aria-label={m.people_type()}
          className={stylex.props(styles.kinds).className}
        >
          <span {...stylex.props(styles.kindName)}>
            {names.length === types.length
              ? m.people_everyType()
              : names.length === 0
                ? m.people_noTypeKey()
                : names.join(m.records_pause())}
          </span>
          <ChevronDownIcon aria-hidden {...stylex.props(styles.chevron)} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={m.people_type()}
        align="end"
        width={248}
        fitViewport
        xstyle={styles.window}
      >
        {types.map(({ id, name }) => (
          <label key={id} {...stylex.props(styles.kind)}>
            <Checkbox
              checked={asked.has(id)}
              onCheckedChange={(on) => {
                const next = new Set(asked)
                if (on) next.add(id)
                else next.delete(id)
                setTypes(next)
              }}
            />
            {name}
            <span {...stylex.props(styles.kindMany)}>{m.queue_many({ count: free(id) })}</span>
          </label>
        ))}
      </PopoverContent>
    </Popover>
  )
}

/** what was taken, and what somebody ought to know before adding them */
function Told({ adding }: { adding: Adding }) {
  const { many, where, labels, shut, back, view } = adding
  const [first, second, ...rest] = where
  const said = (one: (typeof where)[number] | undefined) =>
    one === undefined
      ? []
      : [m.people_fromUnit({ unit: labels.get(one.unitId) ?? '', count: one.many })]
  const warnings = [
    shut.all > 0 ? m.people_shutAll({ count: shut.all }) : null,
    shut.some > 0 ? m.people_shutSome({ count: shut.some }) : null,
    back > 0 ? m.people_takesBack({ count: back }) : null,
  ].filter((one) => one !== null)
  return (
    <div {...stylex.props(styles.told)}>
      <div {...stylex.props(styles.line)}>
        <span role="status" data-testid="taken-many" {...stylex.props(styles.many)}>
          {m.people_picked({ count: many })}
        </span>
        {many > 0 && (
          <>
            <span {...stylex.props(styles.where)}>
              {[...said(first), ...said(second)].join(m.records_comma())}
              {rest.length > 0 && ` ${m.people_andUnits({ count: where.length })}`}
            </span>
            <button
              type="button"
              onClick={() => adding.setShowsTaken(view !== 'taken')}
              {...stylex.props(styles.see)}
            >
              {view === 'taken' ? m.people_seeBack() : m.people_seeTaken()}
            </button>
          </>
        )}
      </div>
      {warnings.map((one) => (
        <div key={one} data-testid="add-warning" {...stylex.props(styles.warn)}>
          {one}
        </div>
      ))}
      <Feedback message={adding.problem} />
    </div>
  )
}

function Face({
  adding,
  title,
  onClose,
}: {
  adding: Adding
  title: typeof DialogTitle
  onClose: () => void
}) {
  const Title = title
  const phone = useIsMobile()
  const failures = useLoadFailure()
  const numberName = useTerm(authTerms.businessNumber)
  const { sources, units, many, view, chosen } = adding
  // in the hand the units come first, and the people of one after it was opened
  const steps = {
    tree: !phone || (view === 'unit' && !chosen),
    people: !phone || view !== 'unit' || chosen,
  }
  return (
    <>
      <div {...stylex.props(styles.head)}>
        <Title className={stylex.props(styles.title).className}>{m.roster_addTitle()}</Title>
        <SearchField
          aria-label={m.people_findToAdd()}
          placeholder={m.people_findToAddHint({ number: numberName })}
          lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
          input={{
            ...adding.find,
            onPaste: (event) => {
              if (adding.paste(event.clipboardData.getData('text/plain'))) event.preventDefault()
            },
            onKeyDown: (event) => {
              if (event.key === 'Enter' && adding.paste(event.currentTarget.value))
                event.preventDefault()
            },
          }}
          xstyle={styles.find}
        />
        <Kinds adding={adding} />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={commonMessages.action_close()}
          onClick={onClose}
          className={stylex.props(styles.close).className}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
      <div {...stylex.props(styles.halves)}>
        <AsyncSection
          pending={sources.isPending && !sources.isError}
          error={sources.isError && sources.data === undefined ? failures.of(sources.error) : null}
          retrying={sources.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void sources.refetch()}
          xstyle={styles.people}
          skeleton={
            <div {...stylex.props(styles.halves)}>
              <div {...stylex.props(styles.units)}>
                <div {...stylex.props(styles.unitHeads)}>
                  <span>{m.table_units()}</span>
                  <span>{m.people_stillFree()}</span>
                </div>
                <UnitsOutline />
              </div>
              {!phone && (
                <div {...stylex.props(styles.people)}>
                  <OutlineRows single lead="box" />
                </div>
              )}
            </div>
          }
        >
          <div {...stylex.props(styles.halves)}>
            {steps.tree && (
              <section aria-label={m.table_units()} {...stylex.props(styles.units)}>
                <div {...stylex.props(styles.unitHeads)}>
                  <span>{m.table_units()}</span>
                  <span>{m.people_stillFree()}</span>
                </div>
                <div {...stylex.props(styles.tree)}>
                  {units.length > 0 && <AddTree adding={adding} />}
                </div>
              </section>
            )}
            {steps.people && (
              <section aria-label={m.people_people()} {...stylex.props(styles.people)}>
                <AddPane adding={adding} />
              </section>
            )}
          </div>
        </AsyncSection>
      </div>
      <div {...stylex.props(styles.foot)}>
        <Told adding={adding} />
        <Button
          variant="outline"
          onClick={onClose}
          className={stylex.props(styles.cancel).className}
        >
          {commonMessages.action_cancel()}
        </Button>
        <Button
          disabled={many === 0 || adding.busy}
          onClick={adding.add}
          className={stylex.props(styles.add).className}
        >
          {many === 0 ? m.people_addKey() : m.people_addMany({ count: many })}
        </Button>
      </div>
    </>
  )
}

export function AddPeople({
  open,
  work,
  numbers,
  onClose,
}: {
  open: boolean
  work: Roster
  numbers: readonly string[]
  onClose: () => void
}) {
  const phone = useIsMobile()
  const adding = useAdding({ work, numbers, onClose })
  // it does not change shape while it is open, whatever is done to the window
  const [risen] = useState(phone)
  return risen ? (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        restfulFocus
        data-testid="add-people"
        xstyle={styles.sheet}
      >
        <Face adding={adding} title={SheetTitle} onClose={onClose} />
      </SheetContent>
    </Sheet>
  ) : (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        size="920px"
        showCloseButton={false}
        restfulFocus
        data-testid="add-people"
        xstyle={styles.dialog}
      >
        <Face adding={adding} title={DialogTitle} onClose={onClose} />
      </DialogContent>
    </Dialog>
  )
}
