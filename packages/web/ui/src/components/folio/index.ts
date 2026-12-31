// A page with its contents beside it: the shape every page of a round has.
//
// One public module (`@qualy/ui/folio`). The frame and the sheet are in
// folio.tsx, the lines on the left in contents.tsx, the head with its tabs in
// head.tsx, what scrolls and what stands at the foot in body.tsx, and the
// same page in the hand - the lines as the page, a sheet from below for each -
// in rise.tsx, with the first line of a page under another in level.tsx, the
// keys that stand at the end of it in key.tsx, and in hand.tsx the cards of a
// page that leads on to others. A whole page of it is in page.tsx, and what a
// sheet about one thing is made of in parts.tsx.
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
  ContentsWaits,
} from './contents.tsx'
export { FolioBack, FolioHead, FolioLine, FolioNotice, FolioTabs, KeyWaits } from './head.tsx'
export { FolioLevel, LevelTools, type WayBack } from './level.tsx'
export { FolioKey, InLevel, useInLevel } from './key.tsx'
export {
  HandCard,
  HandCardWaits,
  HandDue,
  handGlyph,
  HandPage,
  HandRow,
  type HandTile,
  HandTiles,
} from './hand.tsx'
export { FolioAside, FolioBody, FolioFoot, FolioSplit, FootSpace } from './body.tsx'
export { FolioRise, RiseLine, RiseLines } from './rise.tsx'
export { FolioPage } from './page.tsx'
export { SaveFoot } from './save-foot.tsx'
export {
  AsidePart,
  AsideWaits,
  FactList,
  FactWaits,
  FolioLines,
  FolioNote,
  FolioPart,
  HandLine,
  HandWaits,
  LineOf,
  ToldNote,
} from './parts.tsx'
