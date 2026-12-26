import * as stylex from '@stylexjs/stylex'

// What stands over the page - the bars, what is open - while one page crosses
// over into the next (apps/web/src/app.css, `qualy-chrome`). The browser lays
// its pictures of the two pages over everything it has not been told of, whole
// and not as the scroller cuts them, so words that had been scrolled away under
// a bar were drawn across it. A piece named here is laid over them again.
export const overPage = stylex.create({
  head: { viewTransitionName: 'qualy-head', viewTransitionClass: 'qualy-chrome' },
  subject: { viewTransitionName: 'qualy-subject', viewTransitionClass: 'qualy-chrome' },
  foot: { viewTransitionName: 'qualy-foot', viewTransitionClass: 'qualy-chrome' },
})
