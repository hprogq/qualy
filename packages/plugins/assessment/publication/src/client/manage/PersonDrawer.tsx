import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronUpIcon, XIcon } from 'lucide-react'
import { useWhen } from '@qualy/plugin-assessment/client/round'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Button } from '@qualy/ui/button'
import { Sheet, SheetContent, SheetTitle } from '@qualy/ui/sheet'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { publicationApi, type PublicationDetail, type PublicationStage } from '../api.ts'
import { useSeen } from '../paper/source.ts'
import { AsSomebody } from './AsSomebody.tsx'
import type { Settings } from './settings/edited.ts'
import * as m from '#messages'

// The page somebody in a publication has before them, over the list they were
// found in: with when they first looked, whether they contested anything while
// it was open, and the way to the next. Or the same page by itself, as large
// as it will be, for whoever is still deciding what is on it.

const styles = stylex.create({
  panel: {
    flexBasis: { default: 'min(1040px, 100%)', [breakpoints.phone]: '100%' },
    width: { default: 'min(1040px, 100%)', [breakpoints.phone]: '100%' },
    maxWidth: '100%',
    height: '100dvh',
    overflow: 'hidden',
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation3,
  },
  whole: { flexBasis: '100%', width: '100%' },
  head: {
    display: 'flex',
    minHeight: 56,
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 2,
    paddingBlock: 8,
    paddingInlineStart: { default: 28, [breakpoints.phone]: layout.pageGutter },
    paddingInlineEnd: { default: 16, [breakpoints.phone]: 8 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    backgroundColor: tokens.background,
  },
  quiet: { fontSize: 13, color: tokens.mutedForeground },
  name: { margin: 0, fontSize: 'inherit', lineHeight: 'inherit', fontWeight: 600 },
  facts: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 20,
    marginInlineStart: { default: 10, [breakpoints.phone]: 0 },
    paddingInlineStart: { default: 20, [breakpoints.phone]: 0 },
    borderInlineStartWidth: { default: 1, [breakpoints.phone]: 0 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.border,
    fontSize: 13,
    fontVariantNumeric: 'tabular-nums',
  },
  fact: { whiteSpace: 'nowrap' },
  factSays: { marginInlineStart: 7 },
  due: { color: tokens.warningForeground },
  keys: { display: 'flex', marginInlineStart: 'auto', alignItems: 'center', gap: 4 },
  place: {
    marginInlineEnd: 6,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  key: {
    width: { default: 32, [breakpoints.phone]: 44 },
    height: { default: 32, [breakpoints.phone]: 44 },
  },
  glyph: { width: 17, height: 17 },
  page: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
  },
})

export interface DrawerPlace {
  readonly at: number
  readonly of: number
  readonly onPrevious: () => void
  readonly onNext: () => void
}

export function PersonDrawer({
  open,
  publication,
  participantId,
  settings,
  stages,
  place,
  whole = false,
  compact,
  onClose,
}: {
  /** false while it leaves; it keeps drawing whom it was about */
  open: boolean
  publication: PublicationDetail
  participantId: string
  /** what is still being decided; null for what is saved */
  settings: Settings | null
  stages: readonly PublicationStage[]
  /** where they are in the list they were opened from */
  place: DrawerPlace | null
  /** the page by itself, as large as it will be */
  whole?: boolean
  compact: boolean
  onClose: () => void
}) {
  const query = useApiQuery(publicationApi).assessmentPublication
  const { moment } = useWhen()
  const watched = publication.seen !== null && !whole
  const seen = useSeen(participantId === '' ? undefined : publication.id, {
    kind: 'as',
    participantId,
    audience: settings?.audience ?? null,
  })
  const appeals = useQuery({
    ...query.getPublicationAppeals.queryOptions({
      params: { publicationId: publication.id, participantId },
    }),
    enabled: watched && participantId !== '',
    staleTime: 60_000,
  })
  const { data } = seen
  const mine = seen.isPlaceholderData ? null : (data?.mine ?? null)
  const contested = appeals.data?.appeals ?? null
  const looked = data?.seenAt ?? null
  // one may still look once it has ended, and that is said
  const late =
    looked !== null &&
    publication.closesAt !== null &&
    Date.parse(looked) > Date.parse(publication.closesAt)
  const facts = !watched
    ? []
    : [
        ...(mine === null
          ? []
          : [
              {
                name: m.export_seen(),
                says:
                  looked === null
                    ? m.seen_not()
                    : late
                      ? m.seen_late({ at: moment(Date.parse(looked)) })
                      : moment(Date.parse(looked)),
                due: looked === null,
              },
            ]),
        ...(contested === null
          ? []
          : [
              {
                name: m.person_appeals(),
                says: contested === 0 ? m.person_noAppeals() : m.check_claims({ count: contested }),
                due: false,
              },
            ]),
      ]
  return (
    <Sheet open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <SheetContent
        side="right"
        showCloseButton={false}
        restfulFocus
        aria-describedby={undefined}
        xstyle={[styles.panel, whole && styles.whole]}
      >
        <header {...stylex.props(styles.head)}>
          <span {...stylex.props(styles.quiet)}>
            {whole ? m.preview_whole() : m.preview_identity()}
          </span>
          <SheetTitle className={stylex.props(styles.name).className}>
            {mine?.displayName ?? ''}
          </SheetTitle>
          {mine !== null && !compact && (
            <>
              <span {...stylex.props(styles.quiet)}>{mine.units[0]?.name}</span>
              <span {...stylex.props(styles.quiet)}>{mine.businessNo}</span>
            </>
          )}
          {facts.length > 0 && (
            <span data-testid="person-facts" {...stylex.props(styles.facts)}>
              {facts.map(({ name, says, due }) => (
                <span key={name} {...stylex.props(styles.fact)}>
                  <span {...stylex.props(styles.quiet)}>{name}</span>
                  <span {...stylex.props(styles.factSays, due && styles.due)}>{says}</span>
                </span>
              ))}
            </span>
          )}
          <span {...stylex.props(styles.keys)}>
            {place !== null && place.of > 1 && (
              <>
                <span {...stylex.props(styles.place)}>
                  {m.person_place({ at: place.at, of: place.of })}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={m.person_previous()}
                  onClick={place.onPrevious}
                  className={stylex.props(styles.key).className}
                >
                  <ChevronUpIcon aria-hidden {...stylex.props(styles.glyph)} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={m.person_next()}
                  onClick={place.onNext}
                  className={stylex.props(styles.key).className}
                >
                  <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
                </Button>
              </>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={commonMessages.action_close()}
              onClick={onClose}
              className={stylex.props(styles.key).className}
            >
              <XIcon aria-hidden {...stylex.props(styles.glyph)} />
            </Button>
          </span>
        </header>
        <div {...stylex.props(styles.page)}>
          <div style={whole || compact ? undefined : { zoom: 0.88 }}>
            {participantId !== '' && (
              <AsSomebody
                key={participantId}
                publication={publication}
                participantId={participantId}
                settings={settings}
                stages={stages}
                compact={compact}
              />
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
