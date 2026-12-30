// A page that stands by itself, on the front one of several sheets of paper.
//
// The page is in page.tsx, the sheets it lies on in sheets.tsx and how they lie in
// sheet-styles.ts, what the pointer does to them in hooks/use-light.ts, and the ring a key
// turns while it is waited for in turning.tsx. Two more modules are for every page
// there is, and stand apart for it: what one begins with that is reached from such a
// page (`@qualy/ui/sheaf/opening`), and the words by which the one tells the other
// (`@qualy/ui/sheaf/shape`).
export { Sheaf } from './page.tsx'
export { Turning } from './turning.tsx'
export { openFromSheaf, type SheafShape } from './shape.ts'
