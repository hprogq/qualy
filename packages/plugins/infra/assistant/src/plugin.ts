// What another plugin needs to give the assistant an ability
// (docs/adr/0014-assistant-platform-boundary.md). It has no side effects, so
// that a declaration can be read with nothing running.

export {
  AbilityDeclarations,
  Assistant,
  MOVED,
  compileAbilities,
  refused,
  type Ability,
  type AbilityObject,
  type AbilityTools,
  type Cite,
  type Outcome,
  type ReadTool,
  type Refused,
  type Standing,
  type Step,
  type ToolContext,
} from './capability.ts'
