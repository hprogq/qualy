import type { Prompt, Response } from 'effect/ai'
import type { ModelProfile } from '../profiles.ts'

// What a call may cost before it is made, and what it cost once it was.
//
// Prices are yuan per million tokens, which is exactly millionths of a yuan
// per token, so a token count times a price is already in the ledger's unit.
// Both figures are estimates against list prices: the provider's invoice is
// the bill, and this is what stops a runaway loop well before it arrives.

/**
 * An upper bound on the prompt, in tokens, without a tokenizer.
 *
 * One token per character of text overestimates every model probed - Chinese
 * runs near one per character, English far below - and an overestimate only
 * reserves a little more than needed. The structured-output schema travels
 * with the request and is counted by the provider as input, so a fixed
 * allowance covers it.
 */
export const estimateInputTokens = (
  prompt: Prompt.Prompt,
  profile: ModelProfile,
  schemaChars: number,
): number => {
  let tokens = schemaChars
  for (const message of prompt.content) {
    if (typeof message.content === 'string') {
      tokens += message.content.length
      continue
    }
    for (const part of message.content) {
      if (part.type === 'text') tokens += part.text.length
      else if (part.type === 'file') tokens += profile.imageTokenEstimate
      else tokens += JSON.stringify(part).length
    }
  }
  // role markers and the provider's own framing
  return tokens + 64 * prompt.content.length
}

/** whether a prompt carries anything other than text */
export const carriesFiles = (prompt: Prompt.Prompt): boolean =>
  prompt.content.some(
    (message) =>
      typeof message.content !== 'string' && message.content.some((part) => part.type === 'file'),
  )

const micros = (tokens: number, yuanPerMillion: number): bigint =>
  BigInt(Math.ceil(tokens * yuanPerMillion))

/** the most this call may cost: every input token uncached, every output token spent */
export const reservationMicros = (input: {
  profile: ModelProfile
  inputTokens: number
  maxOutputTokens: number
}): bigint =>
  micros(input.inputTokens, input.profile.price.input) +
  micros(input.maxOutputTokens, input.profile.price.output)

export interface TokenUsage {
  readonly inputTokens: number
  readonly cachedInputTokens: number
  readonly outputTokens: number
  readonly reasoningTokens: number
}

/**
 * The provider's count, when it sent one.
 *
 * Undefined when the totals are missing: a call whose usage never arrived is
 * not a call that cost nothing, and zero here would be read as exactly that.
 */
export const usageOf = (usage: Response.Usage | undefined): TokenUsage | undefined => {
  const input = usage?.inputTokens.total
  const output = usage?.outputTokens.total
  if (input === undefined || output === undefined) return undefined
  return {
    inputTokens: input,
    cachedInputTokens: usage?.inputTokens.cacheRead ?? 0,
    outputTokens: output,
    reasoningTokens: usage?.outputTokens.reasoning ?? 0,
  }
}

/** what a call came to at list price, cached input at its own rate */
export const costMicros = (profile: ModelProfile, usage: TokenUsage): bigint => {
  const cached = Math.min(usage.cachedInputTokens, usage.inputTokens)
  return (
    micros(usage.inputTokens - cached, profile.price.input) +
    micros(cached, profile.price.cachedInput) +
    micros(usage.outputTokens, profile.price.output)
  )
}
