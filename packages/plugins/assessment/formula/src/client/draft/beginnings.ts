import {
  ENUM_LABELS,
  normalizeInputSchema,
  type ChoiceSchema,
  type InputSchema,
} from '@qualy/value-schema'
import { DEMONSTRATION } from '../../language/demonstration.ts'
import type { FormulaLanguageClient } from '../language/index.ts'
import { newKey, type DraftContent } from './content.ts'
import * as m from '#messages'

/** a whole formula to read and to make one's own, in the words of its reader */
export const demonstrated = (language: FormulaLanguageClient): DraftContent => {
  const { parameters, examples } = DEMONSTRATION
  const { level, times } = parameters.properties
  return {
    source: language.demonstration(),
    parameters: normalizeInputSchema({
      ...(parameters as InputSchema),
      properties: {
        level: {
          ...(level as ChoiceSchema),
          title: m.demonstration_level(),
          description: m.demonstration_levelNote(),
          [ENUM_LABELS]: {
            national: m.demonstration_national(),
            provincial: m.demonstration_provincial(),
            municipal: m.demonstration_municipal(),
          },
        },
        times: {
          ...times!,
          title: m.demonstration_times(),
          description: m.demonstration_timesNote(),
        },
      },
    }),
    examples: [
      { name: m.demonstration_once(), ...examples.once },
      { name: m.demonstration_often(), ...examples.often },
      { name: m.demonstration_most(), ...examples.most },
    ].map((one) => ({ key: newKey(), ...one })),
  }
}
