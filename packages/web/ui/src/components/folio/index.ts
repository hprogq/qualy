// A page with its contents beside it: the shape every page of a round has.
//
// One public module (`@qualy/ui/folio`). The frame and the sheet are in
// folio.tsx, the lines on the left in contents.tsx, the head with its tabs in
// head.tsx, what scrolls and what stands at the foot in body.tsx, and the
// same page in the hand - the lines as the page, a sheet from below for each -
// in rise.tsx.
export { Folio, FolioSheet, useFolio } from './folio.tsx'
export {
  ContentsAway,
  ContentsGap,
  ContentsGroup,
  ContentsHead,
  ContentsHeading,
  ContentsLine,
  ContentsList,
  ContentsPart,
} from './contents.tsx'
export { FolioHead, FolioLine, FolioNotice, FolioTabs } from './head.tsx'
export { FolioAside, FolioBody, FolioFoot, FolioSplit, FootSpace } from './body.tsx'
export { FolioRise, RiseLine, RiseLines } from './rise.tsx'
