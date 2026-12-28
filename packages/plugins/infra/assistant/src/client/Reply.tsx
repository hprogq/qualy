import * as stylex from '@stylexjs/stylex'
import { Markdown } from '@qualy/ui/markdown'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import type { Cited } from '../view.ts'
import { ObjectName } from './Steps.tsx'
import * as m from '#messages'

const s = stylex.create({
  text: { marginBlock: 12 },
  // it reads on as a part of the sentence, and says that there is more behind it
  cite: {
    borderRadius: 3,
    boxDecorationBreak: 'clone',
    textDecorationLine: 'underline',
    textDecorationStyle: 'dotted',
    textDecorationColor: {
      default: t.mutedForeground,
      ':hover': t.foreground,
    },
    textDecorationThickness: '1.5px',
    textUnderlineOffset: 3,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${t.focusRing}` },
    cursor: 'pointer',
  },
  head: { display: 'grid', gap: 8 },
  name: { margin: 0, fontSize: 14, lineHeight: '20px', fontWeight: 600, overflowWrap: 'anywhere' },
  of: { display: 'flex', minWidth: 0 },
  said: {
    maxHeight: 'min(320px, 45dvh)',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    fontSize: 13.5,
  },
})

/** a source a reply names: what it says is a press away, where it is named */
function Source({ cite }: { cite: Cited }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        {/* a long name goes on over the end of a line, which a button never does */}
        <span
          role="button"
          tabIndex={0}
          data-testid="assistant-cite"
          title={m.showSource()}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            event.currentTarget.click()
          }}
          {...stylex.props(s.cite)}
        >
          {cite.name}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" width={340} aria-label={cite.name}>
        <div {...stylex.props(s.head)}>
          <h3 {...stylex.props(s.name)}>{cite.name}</h3>
          {cite.object !== null && (
            <span {...stylex.props(s.of)}>
              <ObjectName object={cite.object} />
            </span>
          )}
        </div>
        <div tabIndex={0} {...stylex.props(s.said)}>
          <Markdown>{cite.text}</Markdown>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** what the assistant says, with the sources it names to be looked at */
export function Reply({ text, cites }: { text: string; cites: readonly Cited[] }) {
  return (
    <Markdown
      xstyle={s.text}
      names={{
        all: cites.map(({ name }) => name),
        draw: (index) => {
          const cite = cites[index]
          return cite === undefined ? null : <Source cite={cite} />
        },
      }}
    >
      {text}
    </Markdown>
  )
}
