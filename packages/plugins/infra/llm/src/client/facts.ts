import type { ProviderView, SettingsView } from '../api.ts'
import * as m from '#messages'

// What several parts of the page say in the same words: who runs the system,
// what a provider works with, and the parts of a document by their names.

type Fact = readonly [name: string, value: string]

/** who runs this deployment, where it says */
export const operatorFacts = (operator: SettingsView['operator']): readonly Fact[] | null =>
  operator === null
    ? null
    : [
        [m.operator_name(), operator.name],
        [m.operator_contact(), operator.contact],
      ]

/** what a provider works with: one kind of model needs no telling apart */
export const modelFacts = (models: ProviderView['models']): readonly Fact[] => {
  const kinds = [...new Set(models.map(({ kind }) => kind))]
  const named = (kind?: string) =>
    models
      .filter((one) => kind === undefined || one.kind === kind)
      .map(({ name }) => name)
      .join(m.list_and())
  return kinds.length === 1
    ? [[m.processing_model(), named()]]
    : kinds.map((kind) => [models.find((one) => one.kind === kind)!.label, named(kind)])
}

/** the parts of a document by their headings, each with the number it has */
export const partsOf = (body: string) =>
  [...body.matchAll(/^## (?:(\d+)\. )?(.+)$/gmu)].map(([, number, name]) => ({
    number: number ?? null,
    name: name!,
  }))
