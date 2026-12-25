import * as stylex from '@stylexjs/stylex'
import { AtWidth } from '@qualy/ui/at-width'
import { ContentsHead, Folio, FolioBody, FolioHead, FolioSheet } from '@qualy/ui/folio'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'

// A page of questions and the list of one of them, before anything of it is
// known: its contents, its head and as many lines as a window is tall.

const styles = stylex.create({
  lines: { display: 'flex', flexDirection: 'column', gap: 18, paddingInline: 20, paddingBlock: 8 },
  strip: { paddingBlock: 18 },
  rows: {
    display: 'flex',
    flexDirection: 'column',
    gap: 30,
    paddingBlock: 28,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
  },
  row: { display: 'flex', alignItems: 'center', gap: 28 },
})

const Lines = ({ page, title }: { page: string; title: string }) => (
  <FolioSheet label={title}>
    <FolioHead page={page} title={title} ruled>
      <div {...stylex.props(styles.strip)}>
        <Skeleton height={14} width="100%" />
      </div>
    </FolioHead>
    <FolioBody>
      <div data-testid="list-pending" {...stylex.props(styles.rows)}>
        {[22, 30, 26, 34, 20, 28, 24].map((wide) => (
          <div key={wide} {...stylex.props(styles.row)}>
            <Skeleton height={14} width="14%" />
            <Skeleton height={14} width={`${String(wide)}%`} />
            <Skeleton height={14} width="18%" />
          </div>
        ))}
      </div>
    </FolioBody>
  </FolioSheet>
)

export function ListSkeleton({
  page,
  title,
  contents,
}: {
  /** what the page is called, and the list it opens on */
  page: string
  title: string
  /** what its contents are called to whoever hears them */
  contents: string
}) {
  return (
    <>
      <AtWidth from={768}>
        <Folio
          label={contents}
          contents={
            <>
              <ContentsHead title={page} />
              <div {...stylex.props(styles.lines)}>
                {[72, 54, 60, 80, 46, 66].map((wide) => (
                  <Skeleton key={wide} height={14} width={`${String(wide)}%`} />
                ))}
              </div>
            </>
          }
        >
          <Lines page={page} title={title} />
        </Folio>
      </AtWidth>
      <AtWidth below={768}>
        <Folio>
          <Lines page={page} title={title} />
        </Folio>
      </AtWidth>
    </>
  )
}
