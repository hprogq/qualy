import {
  type Asked,
  askedOf,
  fieldsSaid,
  type PromptWords,
  type QuestionAsked,
} from '@qualy/plugin-assessment/plugin'
import { displayTitle } from '@qualy/value-schema'

// A question of a round as a model is told of it.

export interface QuestionSaid {
  readonly text: string
  /** the fields by the names the question gave them, as people call them */
  readonly fields: ReadonlyMap<string, string>
}

export const questionSaid = (question: QuestionAsked, words: PromptWords): QuestionSaid => {
  const asked = askedOf(question)
  return {
    text: [
      `## ${words.item}`,
      [...question.groups, question.title].join(' / '),
      ...(question.guidance ? [`填写说明：${question.guidance}`] : []),
      ...(question.rule ? [`评分依据：${question.rule}`] : []),
      '',
      '## 字段',
      fieldsSaid(asked) || '（没有）',
    ].join('\n'),
    fields: new Map(asked.map((one) => [one.key, titleOf(one)])),
  }
}

const titleOf = ({ schema, field, key }: Asked) => displayTitle(schema, field?.key ?? key, 'zh-CN')
