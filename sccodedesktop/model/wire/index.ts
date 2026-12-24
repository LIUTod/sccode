// Message types
export {
  createAssistantMessage,
  createToolMessage,
  createUserMessage,
  extractText,
  isContentPart,
  isToolCall,
  isToolCallPart,
  mergeInPlace,
} from './message.ts';
export type {
  AudioURLPart,
  ContentPart,
  ImageURLPart,
  Message,
  Role,
  StreamedMessagePart,
  TextPart,
  ThinkPart,
  ToolCall,
  ToolCallPart,
  VideoURLPart,
} from './message.ts';

// Provider interfaces
export * from './provider.ts';
export { createProvider } from './providers/index.ts';
export type { ProviderConfig, ProviderType } from './providers/index.ts';

// Multi-key rotation pool
export { API_KEY_COOLDOWN_MS, createKeyRing } from './keys.ts';
export type { KeyRing, KeyRingOptions } from './keys.ts';

// Model capability matrix
export { UNKNOWN_CAPABILITY, isUnknownCapability } from './capability.ts';
export type { ModelCapability } from './capability.ts';

// Model catalog (models.dev-style) metadata
export {
  catalogBaseUrl,
  catalogModelToCapability,
  catalogProviderModels,
  inferWireType,
} from './catalog.ts';
export type { Catalog, CatalogModel, CatalogModelEntry, CatalogProviderEntry, ModelPrice } from './catalog.ts';

// Core functions
export { generate } from './generate.ts';
export type { GenerateCallbacks, GenerateResult } from './generate.ts';

// Tool wire schema
export type { Tool, ToolAnnotations } from './tool.ts';

// Token usage
export { addUsage, emptyUsage, grandTotal, inputTotal } from './usage.ts';
export type { TokenUsage } from './usage.ts';

// Errors
export {
  APIConnectionError,
  APIContextOverflowError,
  APIEmptyResponseError,
  APIFinishReasonError,
  APIOrphanedToolCallError,
  APIProviderRateLimitError,
  APIRequestTooLargeError,
  APIStatusError,
  APIStreamFormatError,
  APITimeoutError,
  ChatProviderError,
  isContextOverflowStatusError,
  isOrphanedToolCallError,
  isRequestTooLargeError,
  isRetryableGenerateError,
  isRetryableProviderMessage,
} from './errors.ts';

// Rate limit classification
export {
  isUsageLimitError,
  parseRateLimitReason,
} from './rate-limit-utils.ts';
export type { RateLimitReason } from './rate-limit-utils.ts';

// Stream idle watchdog
export {
  StreamIdleTimeoutError,
  getStreamFirstItemTimeoutMs,
  getStreamIdleTimeoutMs,
  iterateWithIdleTimeout,
} from './idle-iterator.ts';
export { noteSystemResume, RESUME_STALL_MS } from './idle-iterator.ts';
export type { IdleTimeoutIteratorOptions } from './idle-iterator.ts';

// Tool call ID sanitization
export {
  normalizeToolCallIdsForProvider,
  sanitizeOpenAIResponsesCallId,
  sanitizeToolCallId,
} from './providers/tool-call-id.ts';
export type { ToolCallIdPolicy } from './providers/tool-call-id.ts';

/**
 * Concrete provider adapters stay off the root barrel because their SDK type
 * graphs pollute downstream declaration bundles. Import them from subpaths:
 * `./providers/anthropic`, `./providers/openai-legacy`, etc.
 */
