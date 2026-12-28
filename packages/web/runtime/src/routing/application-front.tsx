'use client'

import { useEffect } from 'react'
import { Link, useNavigate } from 'react-router'
import * as stylex from '@stylexjs/stylex'
import {
  applicationFigure,
  filedEntries,
  type NamespacedId,
  navigationGroups,
  primaryNavigation,
} from '@qualy/ui-contract'
import { AtWidth } from '@qualy/ui/at-width'
import { FolioPage, FolioSheet, HandCard, handGlyph, HandPage, HandRow } from '@qualy/ui/folio'
import { NamedIcon } from '@qualy/ui/named-icon'
import { useHydrating } from '../document/hydrating.ts'
import { usePageTitle } from '../document/page-title.tsx'
import { ScreenFill } from '../document/screen-fill.tsx'
import { UiSlot, useUiCollection } from '../surfaces/surfaces.tsx'

// The front page of an application: what is filed under it, a card to each of its
// parts.
//
// A desk has that list beside every page of the application and needs no page of it:
// come here with room for the list, the reader is taken on to the first of them. So
// is whoever may see one page of it and no more, wherever they read.
// Whoever declares the application gives it its address (`NavigationGroup.home`).

const useFiled = (application: NamespacedId) => {
  const groups = useUiCollection(navigationGroups)
  const entries = useUiCollection(primaryNavigation)
  const own = groups.filter(({ id, parent }) => id === application || parent === application)
  const ids = new Set<string>(own.map(({ id }) => id))
  return {
    title: groups.find(({ id }) => id === application)?.label ?? '',
    parts: filedEntries(
      entries.filter(({ group }) => group !== undefined && ids.has(group)),
      own,
    ),
  }
}

/** takes the reader on to the first of the pages, and leaves no step behind */
function Onward({ to }: { to: string }) {
  const navigate = useNavigate()
  useEffect(() => void navigate(to, { replace: true }), [navigate, to])
  return null
}

export function ApplicationFront({ application }: { application: NamespacedId }) {
  const { title, parts } = useFiled(application)
  usePageTitle(title)
  // while html of both widths is taken over, nobody has been asked for theirs yet
  const known = !useHydrating()
  const pages = parts
    .flatMap(({ items }) => items)
    .flatMap(({ target }) => (target.kind === 'page' ? [target.path] : []))
  const [first] = pages
  if (first !== undefined && pages.length === 1) return <Onward to={first} />
  return (
    <>
      <ScreenFill />
      <AtWidth from={768}>{known && first !== undefined && <Onward to={first} />}</AtWidth>
      <AtWidth below={768}>
        <FolioPage title={title} opened="">
          <FolioSheet alone>
            <HandPage title={title} data-testid="application-front">
              {parts.map(({ id, label, items }) => (
                <HandCard
                  key={id}
                  leads
                  label={title}
                  // one part alone is the application itself, whose name stands over it
                  name={parts.length > 1 ? label : undefined}
                >
                  {items.map((item) => (
                    <HandRow
                      key={item.id}
                      lead={
                        <NamedIcon
                          name={item.icon}
                          className={stylex.props(handGlyph).className ?? ''}
                        />
                      }
                      name={item.label}
                      figure={
                        <UiSlot token={applicationFigure} context={{ navigationId: item.id }} />
                      }
                      link={(key) => (
                        <Link
                          to={item.target.kind === 'page' ? item.target.path : item.target.href}
                          data-section={item.id}
                          {...key}
                        />
                      )}
                    />
                  ))}
                </HandCard>
              ))}
            </HandPage>
          </FolioSheet>
        </FolioPage>
      </AtWidth>
    </>
  )
}
