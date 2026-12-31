import { Link, type LinkProps } from 'react-router'
import type { NamespacedId } from '@qualy/ui-contract'
import type { ReactNode } from 'react'
import { usePageHref } from '../runtime-context.tsx'
import { useObjectHref } from './page-hooks.ts'
import type { OpenObject } from './open-page.ts'
import type { PageHrefOptions } from './pages.ts'

// An internal link that names a page instead of repeating its path. The id
// is the whole reference: real component values and paths exist only at the
// declaration, and the manifest is where a path comes from. A page the
// current viewer cannot see renders as plain text rather than a link into a
// route that would only bounce them back - or as whatever `unavailable`
// says instead, `null` for nothing at all; a missing `:name` value fails
// loudly in the href builder.
export function PageLink({
  page,
  params,
  search,
  hash,
  children,
  unavailable,
  ...props
}: {
  page: NamespacedId
  children: ReactNode
  unavailable?: ReactNode
} & PageHrefOptions &
  Omit<LinkProps, 'to' | 'children'>) {
  const href = usePageHref(page, { params, search, hash })
  // `null` is an answer - draw nothing - not the absence of one
  if (!href) return <>{unavailable === undefined ? children : unavailable}</>
  return (
    <Link to={href} {...props}>
      {children}
    </Link>
  )
}

/**
 * A link to a thing rather than to a page: it leads to the page that says it
 * is about things of that type. Where this viewer has no such page it is
 * `unavailable`, or its own words when that is left out.
 */
export function ObjectLink({
  object,
  children,
  unavailable,
  ...props
}: {
  object: OpenObject
  children: ReactNode
  unavailable?: ReactNode
} & Omit<LinkProps, 'to' | 'children'>) {
  const href = useObjectHref()(object)
  if (href === undefined) return <>{unavailable === undefined ? children : unavailable}</>
  return (
    <Link to={href} {...props}>
      {children}
    </Link>
  )
}
