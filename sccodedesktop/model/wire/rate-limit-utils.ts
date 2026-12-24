/** What a rate limit is about, by the words of the error: services share no codes for it. */

export type RateLimitReason =
  | 'QUOTA_EXHAUSTED'
  | 'RATE_LIMIT_EXCEEDED'
  | 'MODEL_CAPACITY_EXHAUSTED'
  | 'SERVER_ERROR'
  | 'UNKNOWN';

const ACCOUNT_RATE_LIMIT_PATTERN =
  /\baccount(?:'s)?\b[^\n]{0,80}\brate.?limit\b|\brate.?limit\b[^\n]{0,80}\baccount\b/i;
const INSUFFICIENT_BALANCE_PATTERN = /insufficient.?balance/i;

/**
 * Classify a rate-limit error message into a reason category.
 *
 * Priority: QUOTA (explicit "quota will reset") > MODEL_CAPACITY > QUOTA (account)
 * > RATE_LIMIT > QUOTA (generic) > SERVER_ERROR > UNKNOWN.
 *
 * "quota will reset" / "exhausted your capacity" short-circuits to QUOTA before
 * the MODEL_CAPACITY fallthrough — the word "capacity" appears in both but the
 * long-wait signal means credential rotation, not a 60s backoff.
 */
export function parseRateLimitReason(errorMessage: string): RateLimitReason {
  const lower = errorMessage.toLowerCase();

  if (lower.includes('quota will reset') || lower.includes('exhausted your capacity')) {
    return 'QUOTA_EXHAUSTED';
  }

  if (
    lower.includes('capacity') ||
    lower.includes('overloaded') ||
    lower.includes('529') ||
    lower.includes('503') ||
    lower.includes('resource exhausted')
  ) {
    return 'MODEL_CAPACITY_EXHAUSTED';
  }

  if (ACCOUNT_RATE_LIMIT_PATTERN.test(errorMessage)) {
    return 'QUOTA_EXHAUSTED';
  }

  if (
    lower.includes('per minute') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return 'RATE_LIMIT_EXCEEDED';
  }

  if (
    lower.includes('exhausted') ||
    lower.includes('quota') ||
    lower.includes('usage limit') ||
    INSUFFICIENT_BALANCE_PATTERN.test(errorMessage)
  ) {
    return 'QUOTA_EXHAUSTED';
  }

  if (lower.includes('500') || lower.includes('internal error') || lower.includes('internal server error')) {
    return 'SERVER_ERROR';
  }

  return 'UNKNOWN';
}

/** Persistent usage/quota errors that require credential switch, not retry. */
const USAGE_LIMIT_PATTERN =
  /usage.?limit|usage_limit_reached|usage_not_included|limit_reached|quota.?exceeded|quota.?reached|resource.?exhausted|exhausted your capacity|quota will reset|insufficient.?balance/i;

export function isUsageLimitError(errorMessage: string): boolean {
  return USAGE_LIMIT_PATTERN.test(errorMessage) || ACCOUNT_RATE_LIMIT_PATTERN.test(errorMessage);
}
