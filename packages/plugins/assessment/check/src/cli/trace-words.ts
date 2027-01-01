import type { Trace } from '../server/tracing.ts'

// A trace as a document somebody can read from the top: what was allowed,
// then every look, then the material. What was asked and answered stands
// word for word.

const at = (moment: Date | null) => (moment === null ? '-' : moment.toISOString())

/** text kept as it is, whatever it holds */
const verbatim = (text: string, language = '') => {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map(({ length }) => length))
  const fence = '`'.repeat(Math.max(3, longest + 1))
  return `${fence}${language}\n${text}\n${fence}`
}
const listed = (lines: readonly string[]) =>
  lines.length === 0 ? '- none on record' : lines.map((line) => `- ${line}`).join('\n')

type Look = Trace['looks'][number]
type Exchange = Look['exchanges'][number]

const costOf = ({ call }: Exchange) => {
  if (call === null) return 'call no longer on record'
  const { profile, status, inputTokens, outputTokens, costMicros, latencyMs } = call
  return [
    `${profile}, ${status}`,
    ...(inputTokens === null ? [] : [`${inputTokens} tokens in, ${outputTokens ?? 0} out`]),
    ...(costMicros === null ? [] : [`CNY ${(Number(costMicros) / 1e6).toFixed(6)}`]),
    ...(latencyMs === null ? [] : [`${latencyMs} ms`]),
  ].join('; ')
}

const exchangeWords = (exchange: Exchange, n: number) =>
  [
    `### ${n}. ${exchange.step} (${exchange.prompt}), ${at(exchange.at)}`,
    listed([
      `model: ${costOf(exchange)}`,
      `call: ${exchange.callId}`,
      `pictures sent: ${exchange.pictures.join(', ') || 'none'}`,
    ]),
    'Asked:',
    verbatim(exchange.asked),
    'Answered:',
    verbatim(exchange.answered, 'json'),
  ].join('\n\n')

const lookWords = (look: Look, n: number) =>
  [
    `## Look ${n}: ${look.state}, ${at(look.startedAt)}`,
    listed([
      `id: ${look.id}`,
      `round of review: ${look.instanceId}`,
      `finished: ${at(look.finishedAt)}`,
      `set aside: ${at(look.setAsideAt)}`,
      ...(look.reason === null ? [] : [`came to nothing: ${look.reason}`]),
      `digests: material ${look.material}, basis ${look.basis}, words ${look.words}`,
    ]),
    'Found:',
    verbatim(JSON.stringify(look.finding, null, 2), 'json'),
    ...look.exchanges.map((exchange, i) => exchangeWords(exchange, i + 1)),
  ].join('\n\n')

const readingWords = ({ attachmentId, page, prompt, reading, readAt }: Trace['readings'][number]) =>
  [
    `### ${attachmentId}, page ${page} (${prompt}), ${at(readAt)}`,
    verbatim(JSON.stringify(reading, null, 2), 'json'),
  ].join('\n\n')

/** `institution` is the slug of whose claim it is */
export const traceWords = (trace: Trace, institution: string): string =>
  [
    `# Checks of claim ${trace.entryId}`,
    listed([
      `institution: ${institution} (${trace.tenantId})`,
      `batch: ${trace.batchId}`,
      `person: ${trace.subjectUserId}`,
      `looks: ${trace.looks.length}`,
    ]),
    '## Whether the batch had them checked',
    listed(
      trace.settings.map(
        ({ enabled, changedAt, changedBy }) =>
          `${at(changedAt)}: turned ${enabled ? 'on' : 'off'} by ${changedBy}`,
      ),
    ),
    '## What the person said to it',
    listed(
      trace.answers.map(
        ({ answer, answeredAt, conditions }) =>
          `${at(answeredAt)}: ${answer}, shown ${conditions.join(', ')}`,
      ),
    ),
    ...trace.looks.map((look, i) => lookWords(look, i + 1)),
    '## The material as it was read',
    trace.readings.length === 0 ? listed([]) : trace.readings.map(readingWords).join('\n\n'),
    '',
  ].join('\n\n')
