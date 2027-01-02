import { Schema } from 'effect'
import { OpenAiStructuredOutput, type Prompt, type Response } from 'effect/ai'
import { CREDITS_PER_YUAN, type ModelProfile } from '../profiles.ts'

// What a call may cost before it is made, and what it cost once it was.
//
// Prices are yuan per million tokens, which is exactly millionths of a yuan
// per token, so a token count times a price is already in the ledger's unit.
// Both figures are estimates against list prices: the provider's invoice is
// the bill. The reservation is what a call is admitted against: an estimate
// that lies above what providers have been seen to count, so a settled cost
// above it is recorded and reported rather than assumed impossible.

/**
 * What the provider adds around a request that the request does not show:
 * its chat template and the instructions it wraps a structured-output schema
 * in. The largest difference probed between two models for one prompt was
 * about 200 tokens.
 */
export const REQUEST_FRAMING_TOKENS = 512
/** role markers and separators, per message */
export const MESSAGE_FRAMING_TOKENS = 16

/** the image formats a structured request may carry; anything else is refused before a call */
export const IMAGE_TYPES: ReadonlySet<string> = new Set(['image/png', 'image/jpeg'])
export const MAX_IMAGES = 4
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const MAX_IMAGE_SIDE = 4096

/**
 * Tokens one image may be counted as, from its size in pixels.
 *
 * One token per 28-pixel square, which is the finest patch among the probed
 * families and so counts more tokens than any of them, capped where those
 * providers cap an image. Not a figure any provider promises; the probed
 * screenshot (938 tokens) is below what this gives for it.
 */
export const IMAGE_PATCH = 28
export const IMAGE_TOKEN_CAP = 16_384
export const IMAGE_FRAMING_TOKENS = 8

const utf8 = new TextEncoder()
const bytesOf = (text: string): number => utf8.encode(text).length
/**
 * Bytes of text that count as one token. The providers counted 2.8 to 4.2 of
 * them in the product's own calls (docs/notes/effect-ai.md), so this lies
 * above what comes, without holding a long conversation to a multiple of it.
 */
export const BYTES_PER_TOKEN = 2
const tokensOf = (bytes: number): number => Math.ceil(bytes / BYTES_PER_TOKEN)

/** width and height from a PNG or baseline/progressive JPEG header, or undefined */
export const imageSize = (
  mediaType: string,
  data: Uint8Array,
): { readonly width: number; readonly height: number } | undefined => {
  if (mediaType === 'image/png') {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    if (data.length < 24 || signature.some((byte, index) => data[index] !== byte)) return undefined
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
    return { width: view.getUint32(16), height: view.getUint32(20) }
  }
  if (mediaType === 'image/jpeg') {
    if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return undefined
    let offset = 2
    while (offset + 9 < data.length) {
      if (data[offset] !== 0xff) return undefined
      const marker = data[offset + 1]!
      const length = (data[offset + 2]! << 8) | data[offset + 3]!
      // start-of-frame markers, excluding DHT (C4), JPG (C8) and DAC (CC)
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
      ) {
        return {
          height: (data[offset + 5]! << 8) | data[offset + 6]!,
          width: (data[offset + 7]! << 8) | data[offset + 8]!,
        }
      }
      offset += 2 + length
    }
    return undefined
  }
  return undefined
}

export const imageTokens = (size: { readonly width: number; readonly height: number }): number =>
  Math.min(
    Math.ceil(size.width / IMAGE_PATCH) * Math.ceil(size.height / IMAGE_PATCH),
    IMAGE_TOKEN_CAP,
  ) + IMAGE_FRAMING_TOKENS

/** the json schema the compat client sends for this schema, as bytes */
export const schemaBytes = (schema: Schema.Top): number =>
  bytesOf(JSON.stringify(OpenAiStructuredOutput.toCodecOpenAI(schema).jsonSchema))

export type PromptInspection =
  | { readonly ok: true; readonly inputTokens: number; readonly images: number }
  | { readonly ok: false; readonly reason: 'images-not-supported' | 'input-rejected' }

/** how many bytes a prompt goes out as: its words, and its pictures written out in letters */
export const bytesSent = (prompt: Prompt.Prompt): number =>
  prompt.content.reduce(
    (sum, { content }) =>
      sum +
      (typeof content === 'string'
        ? bytesOf(content)
        : content.reduce(
            (part, one) =>
              part +
              (one.type === 'text'
                ? bytesOf(one.text)
                : one.type === 'file' && one.data instanceof Uint8Array
                  ? Math.ceil(one.data.byteLength / 3) * 4
                  : 0),
            0,
          )),
    0,
  )

/**
 * What the prompt is reserved at in tokens, or why it may not be sent.
 *
 * Text is counted by its UTF-8 bytes, a token for every BYTES_PER_TOKEN.
 * Files are images only - PNG or JPEG, given as bytes so their size can be
 * read - within a count, a byte size and a side length; anything else is
 * refused here rather than sent and counted by somebody else's rules.
 */
export const inspectPrompt = (
  prompt: Prompt.Prompt,
  profile: ModelProfile,
  schemaSize: number,
): PromptInspection => {
  let tokens = REQUEST_FRAMING_TOKENS + tokensOf(schemaSize)
  let images = 0
  for (const message of prompt.content) {
    tokens += MESSAGE_FRAMING_TOKENS
    if (typeof message.content === 'string') {
      tokens += tokensOf(bytesOf(message.content))
      continue
    }
    for (const part of message.content) {
      if (part.type === 'text') {
        tokens += tokensOf(bytesOf(part.text))
        continue
      }
      if (part.type !== 'file') {
        tokens += tokensOf(bytesOf(JSON.stringify(part)))
        continue
      }
      if (!profile.images) return { ok: false, reason: 'images-not-supported' }
      if (!IMAGE_TYPES.has(part.mediaType) || !(part.data instanceof Uint8Array)) {
        return { ok: false, reason: 'input-rejected' }
      }
      if (++images > MAX_IMAGES || part.data.byteLength > MAX_IMAGE_BYTES) {
        return { ok: false, reason: 'input-rejected' }
      }
      const size = imageSize(part.mediaType, part.data)
      if (
        size === undefined ||
        size.width < 1 ||
        size.height < 1 ||
        size.width > MAX_IMAGE_SIDE ||
        size.height > MAX_IMAGE_SIDE
      ) {
        return { ok: false, reason: 'input-rejected' }
      }
      tokens += imageTokens(size)
    }
  }
  return { ok: true, inputTokens: tokens, images }
}

/**
 * What a cost counts for against a limit, in millionths of a credit.
 *
 * The cost is what the provider asks and stays on record as that; a credit is
 * what tenants and people are given to use. One follows from the other
 * by the model, and both are written down with the call, so a number that is
 * changed later changes nothing that was used before.
 */
export const creditMicrosOf = (
  { creditsPerYuan = CREDITS_PER_YUAN }: Pick<ModelProfile, 'creditsPerYuan'>,
  costMicros: bigint,
): bigint => costMicros * BigInt(creditsPerYuan)

const micros = (tokens: number, yuanPerMillion: number): bigint =>
  BigInt(Math.ceil(tokens * yuanPerMillion))

/** the most this call is admitted at: every input token uncached, every output token spent */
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
export const usageOf = (
  usage: Response.FinishPartEncoded['usage'] | undefined,
): TokenUsage | undefined => {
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
