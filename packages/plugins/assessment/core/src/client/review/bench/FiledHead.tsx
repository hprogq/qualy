import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { filed } from './widths.stylex.ts'
import * as m from '#messages'

// What stands over the claim: its name, the version it is read against, and
// how many things there are to look at.

const styles = stylex.create({
  head: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 46,
    flexShrink: 0,
    alignItems: 'center',
    gap: 10,
    paddingInline: { default: 24, [filed.tight]: 20 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  title: { flexShrink: 0, margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  end: { display: 'flex', minWidth: 0, marginInlineStart: 'auto' },
  version: {
    height: { default: 26, [breakpoints.phone]: 40 },
    minWidth: 0,
    flexShrink: 1,
    gap: 4,
    paddingInline: 7,
    fontSize: { default: 12.5, [breakpoints.phone]: 14 },
    fontWeight: 400,
  },
  versionSays: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' },
  glyph: { width: 13, height: 13, flexShrink: 0, color: tokens.mutedForeground },
  line: { display: 'flex', width: '100%', minWidth: 190, alignItems: 'baseline', gap: 16 },
  lineAt: { marginInlineStart: 'auto', fontSize: 12.5, color: tokens.mutedForeground },
})

/** the versions there are to read it against, and which it is read against now */
export interface Comparison {
  readonly versions: readonly { readonly revisionNo: number; readonly at: string }[]
  readonly versus: number | null
  /** how many fields say something else than they did */
  readonly changed: number
  readonly choose: (revisionNo: number | null) => void
}

export function VersionChoice({ comparison }: { comparison: Comparison }) {
  const when = useWhen()
  const { versions, versus, changed, choose } = comparison
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          title={m.bench_compareHint()}
          data-testid="versus"
          data-versus={versus ?? 'none'}
          className={stylex.props(styles.version).className}
        >
          <span {...stylex.props(styles.versionSays)}>
            {versus === null
              ? m.bench_compareOther()
              : m.bench_comparedWith({ no: versus, count: changed })}
          </span>
          <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {versions.map((version) => (
          <DropdownMenuItem key={version.revisionNo} onSelect={() => choose(version.revisionNo)}>
            <span {...stylex.props(styles.line)}>
              {m.review_versionName({ no: version.revisionNo })}
              <span {...stylex.props(styles.lineAt)}>{when.moment(Date.parse(version.at))}</span>
            </span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={() => choose(null)}>{m.bench_compareNone()}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function FiledHead({
  comparison,
  children,
}: {
  comparison: Comparison | null
  /** at its end: what somebody who looked at the material before has to say */
  children?: ReactNode
}) {
  return (
    <header {...stylex.props(styles.head)}>
      <h2 {...stylex.props(styles.title)}>{m.review_payloadTitle()}</h2>
      {comparison !== null && <VersionChoice comparison={comparison} />}
      {children !== undefined && <div {...stylex.props(styles.end)}>{children}</div>}
    </header>
  )
}
