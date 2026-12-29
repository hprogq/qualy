import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import type { NamespacedId } from '@qualy/ui-contract'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { HandLine } from '@qualy/ui/folio'
import { PageLink } from '@qualy/web-runtime'

const styles = stylex.create({
  facts: { display: 'inline-flex', maxWidth: '100%', alignItems: 'center' },
  fact: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    flexShrink: { default: 1, ':first-child': 0 },
  },
  due: { color: tokens.warningForeground },
  apart: {
    width: 1,
    height: 12,
    flexShrink: 0,
    marginInline: 8,
    backgroundColor: tokens.border,
  },
  chevron: { width: 16, height: 16 },
})

/** one thing the library keeps, as a phone lists it: its name, a line of facts, and the way to it */
export function ShelfLine({
  name,
  facts,
  due = false,
  link,
  onOpen,
}: {
  readonly name: ReactNode
  readonly facts: readonly string[]
  /** the first of them is something that waits */
  readonly due?: boolean
  readonly link?: {
    readonly page: NamespacedId
    readonly params: Readonly<Record<string, string>>
  }
  /** what a press does where it leads to no page of its own */
  readonly onOpen?: () => void
}) {
  return (
    <HandLine
      name={name}
      under={
        facts.length > 0 && (
          <span {...stylex.props(styles.facts)}>
            {facts.flatMap((fact, at) => [
              ...(at === 0
                ? []
                : [
                    <span
                      key={`${String(at)} apart`}
                      aria-hidden
                      {...stylex.props(styles.apart)}
                    />,
                  ]),
              <span key={at} {...stylex.props(styles.fact, due && at === 0 && styles.due)}>
                {fact}
              </span>,
            ])}
          </span>
        )
      }
      end={<ChevronRightIcon aria-hidden {...stylex.props(styles.chevron)} />}
      onOpen={onOpen}
      link={
        link === undefined
          ? undefined
          : ({ children, className }) => (
              <PageLink {...link} className={className}>
                {children}
              </PageLink>
            )
      }
    />
  )
}
