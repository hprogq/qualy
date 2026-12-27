import { useId } from 'react'
import * as stylex from '@stylexjs/stylex'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Checkbox } from '@qualy/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { Switch } from '@qualy/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import type { PublicationAudience, PublicationDetail } from '../../api.ts'
import { withinWord } from '../words.ts'
import { lines } from './lines.ts'
import * as m from '#messages'

// Who may see the others, how much of what they came to stands beside their
// names, and in what order they are listed.

const styles = stylex.create({
  setting: { display: 'flex', flexDirection: 'column', gap: 6 },
  select: { width: '100%' },
  number: { display: 'flex', minHeight: 38, alignItems: 'center', gap: 12, cursor: 'pointer' },
  numberName: { flexGrow: 1 },
})

const EVERYBODY = 'all'

export function ListFold({
  publication,
  audience,
  touch,
  onChange,
}: {
  publication: PublicationDetail
  audience: PublicationAudience
  touch: boolean
  onChange: (change: Partial<PublicationAudience>) => void
}) {
  const number = useTerm(authTerms.businessNumber)
  const id = useId()
  const { levels, items } = publication
  const { others, within, order, numbers, ranks } = audience
  // everybody in one unit is everybody
  const scopes = levels.filter(({ units, name }) => units > 1 && name !== null).toReversed()
  // a kind that has only one unit in this round is no narrower than everybody
  const chosen =
    within === null || levels.some(({ id: level, units }) => level === within && units <= 1)
      ? EVERYBODY
      : scopes.some(({ id: level }) => level === within)
        ? within
        : ''
  const size = touch ? 'touch' : 'sm'
  const shows = [
    ['total', m.results_total()],
    ['groups', m.list_groups()],
    ['items', m.list_items()],
  ] as const
  const orders = [
    ['rank', m.order_rank()],
    ['number', m.order_number({ businessNo: number })],
    ['name', m.order_name()],
  ] as const
  return (
    <div {...stylex.props(lines.group)}>
      <div {...stylex.props(styles.setting)}>
        <span id={`${id}-within`} {...stylex.props(lines.label)}>
          {m.set_within()}
        </span>
        <Select
          value={chosen}
          onValueChange={(next) => onChange({ within: next === EVERYBODY ? null : next })}
        >
          <SelectTrigger aria-labelledby={`${id}-within`} xstyle={styles.select}>
            <SelectValue placeholder={m.set_withinPick()} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={EVERYBODY}>{m.level_all()}</SelectItem>
            {scopes.map((level) => (
              <SelectItem key={level.id} value={level.id}>
                {withinWord({ within: level.id }, levels)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div {...stylex.props(styles.setting)}>
        <span {...stylex.props(lines.label)}>{m.own_points()}</span>
        <ToggleGroup
          aria-label={m.list_shows()}
          fill
          size={size}
          value={others}
          onValueChange={(next) => onChange({ others: next as PublicationAudience['others'] })}
        >
          {shows.map(([value, name]) => (
            <ToggleGroupItem key={value} value={value}>
              {name}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {others === 'items' && (
          <div
            role="group"
            aria-label={m.set_items()}
            {...stylex.props(lines.list, items.length > 6 && lines.long)}
          >
            {items.map((item) => {
              const on = audience.items.includes(item.id)
              return (
                <label key={item.id} {...stylex.props(lines.line)}>
                  <Checkbox
                    checked={on}
                    onCheckedChange={() =>
                      onChange({
                        items: items
                          .map((one) => one.id)
                          .filter((one) => (one === item.id ? !on : audience.items.includes(one))),
                      })
                    }
                  />
                  <span {...stylex.props(lines.words)}>{item.title}</span>
                  {!item.channels.includes('participant') && (
                    <span {...stylex.props(lines.about)}>{m.set_itemRecorded()}</span>
                  )}
                </label>
              )
            })}
          </div>
        )}
      </div>
      <div {...stylex.props(styles.setting)}>
        <span {...stylex.props(lines.label)}>{m.people_order()}</span>
        <ToggleGroup
          aria-label={m.people_order()}
          fill
          size={size}
          value={order}
          onValueChange={(next) =>
            onChange({
              order: next as PublicationAudience['order'],
              // nobody can follow an order they are not told
              ...(next === 'number' ? { numbers: true } : {}),
            })
          }
        >
          {orders.map(([value, name]) => (
            <ToggleGroupItem
              key={value}
              value={value}
              disabled={value === 'rank' && ranks.length === 0}
            >
              {name}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <label {...stylex.props(styles.number)}>
        <span {...stylex.props(styles.numberName)}>{m.list_numbers({ businessNo: number })}</span>
        <Switch
          aria-label={m.list_numbers({ businessNo: number })}
          checked={numbers}
          onCheckedChange={(next: boolean) =>
            onChange({
              numbers: next,
              ...(!next && order === 'number' ? { order: 'name' as const } : {}),
            })
          }
        />
      </label>
    </div>
  )
}
