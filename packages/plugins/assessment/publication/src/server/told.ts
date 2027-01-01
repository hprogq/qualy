import { Effect, Layer } from 'effect'
import { amountOf } from '../amounts.ts'
import { PublicationReading } from '../plugin.ts'
import type { Standing } from '../standing.ts'
import type { PublicationRow } from './db.ts'
import { Publications } from './publications.ts'

// The reads of the pages, for another plugin (../plugin.ts).

const amount = (cents: number | null) => (cents === null ? null : amountOf(cents))
const told = (publication: PublicationRow, { state, opensAt, closesAt }: Standing) => ({
  id: publication.id,
  name: publication.name,
  state,
  asOf: publication.asOf,
  people: publication.people,
  opensAt,
  closesAt,
})

export const toldLayer = Layer.effect(
  PublicationReading,
  Effect.gen(function* () {
    const { reading, showing, checking } = yield* Publications
    return {
      list: (batchId, page, as) =>
        reading.list(as.tenantId, batchId, page, as).pipe(
          Effect.map(({ items, total, page, timezone }) => ({
            items: items.map(({ publication, standing }) => ({
              ...told(publication, standing),
              ownTotal: null,
            })),
            total,
            page,
            timezone,
            publishes: true,
          })),
          Effect.catchTag('ACCESS_DENIED', () =>
            Effect.map(showing.mine(as.tenantId, batchId, as), ({ timezone, publications }) => ({
              items: publications.map(({ publication, standing, total }) => ({
                ...told(publication, standing),
                ownTotal: total,
              })),
              total: publications.length,
              page: 1,
              timezone,
              publishes: false,
            })),
          ),
        ),
      differences: (id, against, page, as) =>
        checking.differences(as.tenantId, id, against, page, as).pipe(
          Effect.map(({ items, total, page, titles }) => ({
            items: items.map(
              ({ name, number, unit, kind, from, to, placeFrom, placeTo, items }) => ({
                name,
                number,
                unit,
                kind,
                from: amount(from),
                to: amount(to),
                placeFrom,
                placeTo,
                items: items.map((item) => ({
                  title: titles.get(item.itemId) ?? '',
                  from: item.from,
                  to: item.to,
                })),
              }),
            ),
            total,
            page,
          })),
        ),
    }
  }),
)
