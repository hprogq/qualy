// What another plugin needs to give the assistant an ability
// (docs/adr/0014-assistant-platform-boundary.md). It has no side effects, so
// that a declaration can be read with nothing running.

export {
  AbilityDeclarations,
  Assistant,
  MOVED,
  MaterialDeclarations,
  PlaceDeclarations,
  compileAbilities,
  refused,
  type Ability,
  type AbilityTools,
  type Ask,
  type PlaceAsk,
  type Cite,
  type ResultBlock,
  type ResultCard,
  type DeclaredMaterial,
  type MaterialText,
  type Outcome,
  type Passage,
  type OperationTool,
  type ReadTool,
  type Refused,
  type Standing,
  type Step,
  type ToolContext,
} from './capability.ts'
