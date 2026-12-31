'use client'
import type { CalculatorEditorContext } from '@qualy/plugin-assessment/surfaces'
import { FORMULA_REF, FormulaPart } from './binding/FormulaPart.tsx'

// The seat a formula takes on the page a question's scoring is set on: drawn
// for a question that is scored by one, and nothing for any other.

export default function CalculatorEditor({ context }: { context: CalculatorEditorContext }) {
  return context.calculator.ref === FORMULA_REF ? <FormulaPart context={context} /> : null
}
