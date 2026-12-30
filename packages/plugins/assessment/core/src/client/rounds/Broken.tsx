import { createContext, Fragment, use, useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { cutsOf, piecesOf } from './cuts.ts'

/** what the names of the page were broken by where a server drew them, by the name */
export type GivenCuts = Readonly<Record<string, readonly number[]>>

export const Cuts = createContext<GivenCuts>({})

const styles = stylex.create({
  name: { wordBreak: 'keep-all', overflowWrap: 'anywhere' },
  whole: { whiteSpace: 'nowrap' },
})

/** the name of a round, which goes on to another line between its words only */
export function Broken({ name, balanced }: { name: string; balanced?: stylex.StyleXStyles }) {
  const given = use(Cuts)
  const cuts = Object.hasOwn(given, name) ? given[name] : undefined
  const pieces = useMemo(() => piecesOf(name, cuts ?? cutsOf(name)), [name, cuts])
  return (
    <span {...stylex.props(styles.name, balanced)}>
      {pieces.map(({ text, whole, after }, at) => (
        <Fragment key={at}>
          {whole ? <span {...stylex.props(styles.whole)}>{text}</span> : text}
          {after === '' ? <wbr /> : after}
        </Fragment>
      ))}
    </span>
  )
}
