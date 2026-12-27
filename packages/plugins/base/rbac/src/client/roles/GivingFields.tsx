import * as stylex from '@stylexjs/stylex'
import { ConfirmDialog, Feedback, Field } from '@qualy/ui/admin'
import { ToldNote } from '@qualy/ui/folio'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useIsMobile } from '@qualy/ui/use-mobile'
import * as commonMessages from '@qualy/web-i18n/messages'
import { UnitsField } from '@qualy/web-table/units-field'
import { whyNotWords } from '../rules/grant-words.ts'
import { TermField } from './TermField.tsx'
import type { GivenRole, Giving } from './use-giving.ts'
import * as m from '#messages'

/** as many of the ones who cannot hold it as are named */
const NAMED = 6

const styles = stylex.create({
  what: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gap: 20,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    paddingBlock: { default: '16px 26px', [breakpoints.phone]: '16px 24px' },
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
  },
  title: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    margin: 0,
    marginBlockEnd: -8,
    fontSize: 14,
    lineHeight: '22px',
    fontWeight: 600,
  },
  where: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10 },
  quiet: { fontSize: 13, color: tokens.mutedForeground },
  first: { margin: 0, fontSize: 14, color: tokens.mutedForeground },
  refused: { display: 'block' },
  why: { color: tokens.mutedForeground },
})

/** where a role is held, how far it reaches there and until when */
export function GivingFields({
  giving,
  role,
  title,
  single = false,
}: {
  giving: Giving
  role: GivenRole | null
  title: string
  /** it is given to one person, whose own unit is one unit */
  single?: boolean
}) {
  const phone = useIsMobile()
  const { org, places, units, fits, sole, named, where, coverage, term, refused, problem } = giving
  return (
    <div {...stylex.props(styles.what)}>
      <h3 {...stylex.props(styles.title)}>{title}</h3>
      {role === null ? (
        <p {...stylex.props(styles.first)}>{m.give_first()}</p>
      ) : (
        <>
          {org && (
            <>
              <Field label={m.audit_at()} required>
                {() =>
                  places.data === undefined ? (
                    <Skeleton height={34} width="60%" />
                  ) : sole !== null ? (
                    <span>{units.find(({ id }) => id === sole)?.name}</span>
                  ) : (
                    <div {...stylex.props(styles.where)}>
                      <ToggleGroup
                        aria-label={m.audit_at()}
                        size={phone ? 'touch' : 'sm'}
                        value={where}
                        onValueChange={(next) =>
                          next !== '' && giving.setWhere(next as 'named' | 'own')
                        }
                      >
                        <ToggleGroupItem value="named">{m.role_atNamed()}</ToggleGroupItem>
                        <ToggleGroupItem value="own">
                          {single ? m.give_atOwn() : m.role_atOwn()}
                        </ToggleGroupItem>
                      </ToggleGroup>
                      {where === 'named' ? (
                        <UnitsField
                          label={m.audit_at()}
                          units={units}
                          chosen={named}
                          may={(id) => fits.has(id)}
                          why={(id) =>
                            fits.has(id) ? undefined : m.role_unitUnfit({ name: role.name })
                          }
                          onChange={giving.setUnitIds}
                        />
                      ) : (
                        <span {...stylex.props(styles.quiet)}>
                          {single ? m.give_atOwnSays() : m.role_atOwnSays()}
                        </span>
                      )}
                    </div>
                  )
                }
              </Field>
              <Field label={m.role_reach()}>
                {() => (
                  <div {...stylex.props(styles.where)}>
                    <ToggleGroup
                      aria-label={m.role_reach()}
                      size={phone ? 'touch' : 'sm'}
                      value={coverage}
                      onValueChange={(next) =>
                        next !== '' && giving.setCoverage(next as 'self' | 'subtree')
                      }
                    >
                      <ToggleGroupItem value="subtree">{m.role_withBelow()}</ToggleGroupItem>
                      <ToggleGroupItem value="self">{m.role_unitOnly()}</ToggleGroupItem>
                    </ToggleGroup>
                  </div>
                )}
              </Field>
            </>
          )}
          <TermField term={term} />
        </>
      )}
      {refused.length > 0 && (
        <ToldNote due data-testid="give-refused">
          {m.role_refused({ count: refused.length })}
          {refused.slice(0, NAMED).map((one) => (
            <span key={one.userId} {...stylex.props(styles.refused)}>
              {one.displayName}{' '}
              <span {...stylex.props(styles.why)}>{whyNotWords(one.refusal)}</span>
            </span>
          ))}
          {refused.length > NAMED && (
            <span {...stylex.props(styles.refused, styles.why)}>
              {m.role_refusedMore({ count: refused.length - NAMED })}
            </span>
          )}
        </ToldNote>
      )}
      <Feedback message={problem} />
    </div>
  )
}

/** the role that carries everything is asked about once more before it is given */
export function AdministratorAsk({
  open,
  role,
  giving,
  onClose,
}: {
  open: boolean
  role: GivenRole | null
  giving: Giving
  onClose: () => void
}) {
  return (
    <ConfirmDialog
      open={open}
      title={m.role_giveAdminTitle({ name: role?.name ?? '', count: giving.left })}
      description={m.grants_administratorBody()}
      confirmLabel={m.action_grant()}
      cancelLabel={commonMessages.action_cancel()}
      pending={giving.pending}
      onCancel={onClose}
      onConfirm={() => {
        onClose()
        void giving.act()
      }}
    />
  )
}
