// How wide the front sheet of a page is, and the word of it that the next page
// is given: said in the html, so that the script before the first paint, the
// stylesheet and whoever leaves such a page all go by the same two attributes.

export type SheafShape = 'narrow' | 'wide'

/** on the root of a page: it is out of a sheet of this shape that it comes */
const ENTRANCE = 'data-document-entrance'

/** the shape of the sheet the page on the screen stands on; nothing where it stands on none */
export const sheafOnScreen = (): SheafShape | undefined => {
  const said = document.querySelector('[data-sheaf]')?.getAttribute('data-sheaf')
  return said === 'narrow' || said === 'wide' ? said : undefined
}

/** it has come, and what is opened from now on comes as anything else does */
export const sheafOpened = (): void => document.documentElement.removeAttribute(ENTRANCE)

/** as long as the page that was left is seen going out over the next one (app.css has the same for a document) */
const LEFT_MS = 160

/**
 * The page that takes the place of this one, in the same document, comes out of
 * its sheet (opening.tsx). Said while this one is being taken away and is still
 * there: what was written on it goes out over that, as it does between documents.
 * A picture of it is kept for that, for the router takes the page itself.
 */
export const openFromSheaf = (): void => {
  const shape = sheafOnScreen()
  const page = document.querySelector<HTMLElement>('[data-sheaf]')
  const over = document.querySelector<HTMLElement>('[data-sheaf-opening]')
  // whoever asks for less motion is shown none of it, and it would never be over
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  if (shape === undefined || page === null || over === null) return
  const left = page.cloneNode(true) as HTMLElement
  left.removeAttribute('data-sheaf')
  Object.assign(left.style, {
    position: 'absolute',
    insetInline: '0',
    top: `${String(-window.scrollY)}px`,
  })
  over.append(left)
  // this page may have come out of one itself: what is over begins again only once it
  // is seen to have been taken away
  sheafOpened()
  over.getBoundingClientRect()
  document.documentElement.setAttribute(ENTRANCE, shape)
  const goes = left.animate({ opacity: [1, 0] }, { duration: LEFT_MS, easing: 'ease-out' })
  goes.addEventListener('finish', () => left.remove())
  goes.addEventListener('cancel', () => left.remove())
}

/** what the document on the screen came out of, while that is of any use */
export const sheafEntered = (): string | null => document.documentElement.getAttribute(ENTRANCE)
