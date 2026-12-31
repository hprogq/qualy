import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowUpRightIcon } from 'lucide-react'
import { inputOrder } from '@qualy/value-schema'
import { useList, useLocale } from '@qualy/web-i18n'
import { LoadFailure, PageLink, useLoadFailure } from '@qualy/web-runtime'
import { useWhen } from '@qualy/web-runtime/when'
import { ChooseTag, ChooseWindow } from '@qualy/ui/choose-window'
import { OutlineRows } from '@qualy/ui/outline'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Marked } from '@qualy/web-table/marked'
import { Seek } from '@qualy/web-table/seek'
import { ParameterChips } from './ParameterChips.tsx'
import { parametersOf } from './parameters-of.ts'
import type { OfferedFormula, OfferedVersion, useOffers } from './use-offers.ts'
import * as m from '#messages'

// Which published formula a question is scored by: the formulas at the left,
// and of the one that is looked at its versions, what it takes, and which
// questions of the round are scored by it already.

const styles = stylex.create({
  filter: { width: { default: 150, [breakpoints.phone]: 118 }, flexShrink: 0 },
  title: {
    margin: 0,
    fontSize: 19,
    lineHeight: '28px',
    fontWeight: 600,
    letterSpacing: '-0.012em',
    overflowWrap: 'anywhere',
  },
  says: {
    margin: 0,
    marginBlockStart: 2,
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    lineHeight: { default: '21px', [breakpoints.phone]: '23px' },
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
  },
  heading: {
    margin: 0,
    marginBlockStart: 26,
    marginBlockEnd: 11,
    fontSize: 15,
    lineHeight: '22px',
    fontWeight: 600,
  },
  count: {
    marginInlineStart: 7,
    fontWeight: 500,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  versions: { borderRadius: 14, overflow: 'hidden', boxShadow: `0 0 0 1px ${tokens.border}` },
  version: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 62,
    alignItems: 'center',
    gap: 14,
    paddingBlock: '9px 10px',
    paddingInline: 16,
    borderWidth: 0,
    borderBlockStartWidth: { default: 1, ':first-child': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontFamily: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover:not(:disabled)': tokens.surfaceInset },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  held: { color: tokens.mutedForeground },
  radio: {
    width: 18,
    height: 18,
    boxSizing: 'border-box',
    flexShrink: 0,
    borderRadius: '50%',
    boxShadow: `inset 0 0 0 1.5px color-mix(in oklab, ${tokens.foreground} 22%, transparent)`,
  },
  radioOn: { boxShadow: `inset 0 0 0 5.5px ${tokens.foreground}` },
  words: { minWidth: 0, flexGrow: 1 },
  first: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 },
  name: { lineHeight: '21px', fontWeight: 600, overflowWrap: 'anywhere' },
  small: {
    display: 'block',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
  },
  when: {
    flexShrink: 0,
    fontSize: 13.5,
    lineHeight: '21px',
    textAlign: 'end',
    fontVariantNumeric: 'tabular-nums',
  },
  uses: { margin: 0, lineHeight: '23px', color: tokens.surfaceMutedForeground },
  manage: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    marginBlockStart: 6,
    fontWeight: 500,
    color: tokens.foreground,
  },
  glyph: { width: 14, height: 14 },
})

type Offers = ReturnType<typeof useOffers>

export function ChooseFormula({
  open,
  offers: { read, formulas, versions },
  versionId,
  later,
  uses,
  onUse,
  onClose,
}: {
  /** false while it goes away */
  open: boolean
  offers: Offers
  /** the one the question is scored by now */
  versionId: string | null
  /** it was opened for a newer version of that one */
  later: boolean
  /** which other questions of the round are scored by which version */
  uses: readonly { readonly title: string; readonly versionId: string }[]
  onUse: (versionId: string) => void
  onClose: () => void
}) {
  const locale = useLocale()
  const listed = useList()
  const failure = useLoadFailure()
  const [find, setFind] = useState('')
  const [only, setOnly] = useState<'all' | 'used'>('all')
  const [looked, setLooked] = useState<string | null>(null)
  /** the version meant of a formula; where none was picked, the one in use or else the newest */
  const [picked, setPicked] = useState<Readonly<Record<string, string>>>({})
  const sought = find.trim()

  const functionOf = useMemo(
    () => new Map(versions.map((one) => [one.versionId, one.functionId])),
    [versions],
  )
  const usedBy = useMemo(() => {
    const by = new Map<string, string[]>()
    for (const { title, versionId: used } of uses) {
      const id = functionOf.get(used)
      if (id !== undefined) by.set(id, [...(by.get(id) ?? []), title])
    }
    return by
  }, [uses, functionOf])
  const current = versionId === null ? undefined : functionOf.get(versionId)
  const matches = ({ name, description, versions: own }: OfferedFormula) => {
    const needle = sought.toLowerCase()
    return (
      needle === '' ||
      [name, description, ...parametersOf(own[0]!.parameters, locale).map((one) => one.name)].some(
        (words) => words.toLowerCase().includes(needle),
      )
    )
  }
  const shown = formulas.filter(
    (one) =>
      (only === 'all' || usedBy.has(one.functionId) || one.functionId === current) && matches(one),
  )
  const at =
    shown.find(({ functionId }) => functionId === (looked ?? current)) ??
    (looked === null ? shown[0] : undefined) ??
    shown[0]
  const meant = (formula: OfferedFormula): OfferedVersion => {
    const { versions: own } = formula
    const newest = own.find(({ offered }) => offered) ?? own[0]!
    return (
      own.find((one) => one.versionId === picked[formula.functionId]) ??
      (later ? undefined : own.find((one) => one.versionId === versionId)) ??
      newest
    )
  }
  const chosen = at === undefined ? undefined : meant(at)

  const comesTo = (): string => {
    if (chosen === undefined) return ''
    if (chosen.versionId === versionId) return m.binding_impactChosen()
    const names = inputOrder(chosen.parameters)
    const now = versions.find((one) => one.versionId === versionId)
    if (now === undefined || now.functionId !== chosen.functionId) {
      return m.binding_impactFresh({ count: names.length })
    }
    const had = inputOrder(now.parameters)
    const added = names.filter((one) => !had.includes(one)).length
    const removed = had.filter((one) => !names.includes(one)).length
    return added > 0
      ? m.binding_impactAdded({ count: added })
      : removed > 0
        ? m.binding_impactRemoved({ count: removed })
        : m.binding_impactSame()
  }

  const coming = read.isPending || (read.hasNextPage && !read.isError)
  return (
    <ChooseWindow
      open={open}
      testId="choose-formula"
      title={m.binding_choose()}
      seek={<Seek whole label={m.binding_seek()} sought={find} onSeek={setFind} />}
      filter={
        <Select value={only} onValueChange={(next) => setOnly(next as 'all' | 'used')}>
          <SelectTrigger aria-label={m.binding_filter()} xstyle={styles.filter}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{m.binding_filterAll()}</SelectItem>
            <SelectItem value="used">{m.binding_filterUsed()}</SelectItem>
          </SelectContent>
        </Select>
      }
      label={m.binding_title()}
      lines={shown.map(({ functionId, name, description }) => ({
        key: functionId,
        name: <Marked text={name} sought={sought} />,
        tag: functionId === current ? m.binding_inUse() : undefined,
        says: description === '' ? undefined : <Marked text={description} sought={sought} />,
      }))}
      at={at?.functionId ?? null}
      onLook={setLooked}
      none={
        coming ? null : read.isError ? (
          <LoadFailure
            size="section"
            failure={failure.of(read.error)}
            onRetry={() => void read.refetch()}
            retrying={read.isFetching}
          />
        ) : formulas.length === 0 ? (
          <>
            {m.binding_emptyTitle()}
            <br />
            <PageLink
              page="assessment-formula/list"
              target="_blank"
              unavailable={null}
              {...stylex.props(styles.manage)}
            >
              {m.binding_manage()}
              <ArrowUpRightIcon aria-hidden {...stylex.props(styles.glyph)} />
            </PageLink>
          </>
        ) : (
          m.binding_noMatchTitle()
        )
      }
      after={coming ? <OutlineRows single rows={shown.length === 0 ? 8 : 2} /> : undefined}
      detail={at?.name ?? m.binding_title()}
      foot={{
        says: comesTo(),
        ready: false,
        key: m.binding_use(),
        disabled: chosen === undefined || chosen.versionId === versionId,
        onAct: () => chosen !== undefined && onUse(chosen.versionId),
      }}
      onClose={onClose}
    >
      {at !== undefined && chosen !== undefined && (
        <>
          <h3 {...stylex.props(styles.title)}>{at.name}</h3>
          {at.description !== '' && <p {...stylex.props(styles.says)}>{at.description}</p>}
          <h4 {...stylex.props(styles.heading)}>{m.binding_colVersion()}</h4>
          <Versions
            formula={at}
            chosen={chosen}
            versionId={versionId}
            onPick={(next) => setPicked((was) => ({ ...was, [at.functionId]: next }))}
          />
          <h4 {...stylex.props(styles.heading)}>
            {m.binding_colParameters()}
            <span {...stylex.props(styles.count)}>{inputOrder(chosen.parameters).length}</span>
          </h4>
          <ParameterChips parameters={parametersOf(chosen.parameters, locale)} sought={sought} />
          {usedBy.has(at.functionId) && (
            <>
              <h4 {...stylex.props(styles.heading)}>{m.binding_uses()}</h4>
              <p {...stylex.props(styles.uses)}>{listed(usedBy.get(at.functionId)!)}</p>
            </>
          )}
        </>
      )}
    </ChooseWindow>
  )
}

function Versions({
  formula: { versions },
  chosen,
  versionId,
  onPick,
}: {
  formula: OfferedFormula
  chosen: OfferedVersion
  versionId: string | null
  onPick: (versionId: string) => void
}) {
  const { day } = useWhen()
  const newest = versions.find(({ offered }) => offered)
  return (
    <div role="radiogroup" aria-label={m.binding_colVersion()} {...stylex.props(styles.versions)}>
      {versions.map((one) => {
        const on = one.versionId === chosen.versionId
        const mine = one.versionId === versionId
        const notes = one.offered || mine ? (one.releaseNotes ?? '') : m.binding_withdrawn()
        return (
          <button
            key={one.versionId}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={!one.offered && !mine}
            data-testid="formula-version"
            data-version-id={one.versionId}
            onClick={() => onPick(one.versionId)}
            {...stylex.props(styles.version, !one.offered && !mine && styles.held)}
          >
            <span aria-hidden {...stylex.props(styles.radio, on && styles.radioOn)} />
            <span {...stylex.props(styles.words)}>
              <span {...stylex.props(styles.first)}>
                <span {...stylex.props(styles.name)}>
                  {one.releaseName || m.binding_releaseNo({ no: one.versionNo })}
                </span>
                {one.versionId === newest?.versionId && versions.length > 1 && (
                  <ChooseTag>{m.binding_newest()}</ChooseTag>
                )}
                {mine && <ChooseTag>{m.binding_inUse()}</ChooseTag>}
              </span>
              {notes.trim() !== '' && <span {...stylex.props(styles.small)}>{notes}</span>}
            </span>
            <span {...stylex.props(styles.when)}>
              {m.binding_releaseNo({ no: one.versionNo })}
              <span {...stylex.props(styles.small)}>{day(Date.parse(one.publishedAt))}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
