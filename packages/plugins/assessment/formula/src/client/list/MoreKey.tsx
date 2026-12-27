import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import * as m from '#messages'

const styles = stylex.create({
  more: { alignSelf: 'flex-start', flexShrink: 0, marginBlock: 8, marginInlineStart: 14 },
})

/** the rest of a list, as far as there is any */
export const MoreKey = ({
  read,
}: {
  readonly read: {
    readonly hasNextPage: boolean
    readonly isFetchingNextPage: boolean
    readonly fetchNextPage: () => unknown
  }
}) =>
  read.hasNextPage ? (
    <Button
      variant="ghost"
      size="sm"
      data-testid="formula-lines-more"
      disabled={read.isFetchingNextPage}
      onClick={() => read.fetchNextPage()}
      className={stylex.props(styles.more).className}
    >
      {m.list_more()}
    </Button>
  ) : null
