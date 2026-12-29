import * as stylex from '@stylexjs/stylex'
import { useStands, waveAt, Words } from '@qualy/ui/outline'
import { sheetStyles as g } from './styles.ts'

const styles = stylex.create({
  fades: { maskImage: 'linear-gradient(to bottom, #000 45%, transparent 98%)' },
})

const LINES = Array.from({ length: 16 }, (_, at) => at)
const WIDE = [
  [38, 52, 30, 46],
  [40, 46, 58],
  [58, 40, 50],
] as const

/** a list before anybody knows what it has */
export function GridWaiting() {
  useStands()
  return (
    <div aria-hidden {...stylex.props(g.scroll)}>
      <table {...stylex.props(g.table, styles.fades)}>
        <thead>
          <tr>
            <th {...stylex.props(g.head, g.number, g.sized('52px'))} />
            <th {...stylex.props(g.head)}>
              <Words w={64} />
            </th>
            <th {...stylex.props(g.head, g.sized('190px'))}>
              <Words w={52} />
            </th>
            <th {...stylex.props(g.head, g.sized('190px'))}>
              <Words w={52} />
            </th>
            <th {...stylex.props(g.head, g.spare, g.sized('47px'))} />
          </tr>
        </thead>
        <tbody>
          {LINES.map((line) => (
            <tr key={line} {...stylex.props(waveAt(line))}>
              <td {...stylex.props(g.cell, g.number)} />
              {WIDE.map((wide, at) => (
                <td key={at} {...stylex.props(g.cell)}>
                  <Words w={`${String(wide[line % wide.length]!)}%`} />
                </td>
              ))}
              <td {...stylex.props(g.cell, g.spare)} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
