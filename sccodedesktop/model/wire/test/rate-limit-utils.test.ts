import {
  isUsageLimitError,
  parseRateLimitReason,
} from '#/rate-limit-utils';
import { describe, expect, it } from 'vitest';

describe('parseRateLimitReason', () => {
  it('classifies explicit quota-will-reset as QUOTA_EXHAUSTED', () => {
    expect(parseRateLimitReason('You have exhausted your capacity. Your quota will reset after 24h')).toBe(
      'QUOTA_EXHAUSTED',
    );
    expect(parseRateLimitReason('quota will reset at 2026-01-01')).toBe('QUOTA_EXHAUSTED');
  });

  it('classifies overloaded / 529 / 503 as MODEL_CAPACITY_EXHAUSTED', () => {
    expect(parseRateLimitReason('The model is overloaded')).toBe('MODEL_CAPACITY_EXHAUSTED');
    expect(parseRateLimitReason('Server returned 529')).toBe('MODEL_CAPACITY_EXHAUSTED');
    expect(parseRateLimitReason('503 Service Unavailable')).toBe('MODEL_CAPACITY_EXHAUSTED');
    expect(parseRateLimitReason('resource exhausted')).toBe('MODEL_CAPACITY_EXHAUSTED');
  });

  it('classifies per-minute rate limit as RATE_LIMIT_EXCEEDED', () => {
    expect(parseRateLimitReason('Rate limit per minute exceeded')).toBe('RATE_LIMIT_EXCEEDED');
    expect(parseRateLimitReason('too many requests')).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('classifies generic quota / exhausted / usage limit as QUOTA_EXHAUSTED', () => {
    expect(parseRateLimitReason('quota exceeded')).toBe('QUOTA_EXHAUSTED');
    expect(parseRateLimitReason('usage limit reached')).toBe('QUOTA_EXHAUSTED');
    expect(parseRateLimitReason('insufficient balance')).toBe('QUOTA_EXHAUSTED');
  });

  it('classifies 500 / internal error as SERVER_ERROR', () => {
    expect(parseRateLimitReason('internal server error')).toBe('SERVER_ERROR');
    expect(parseRateLimitReason('500 internal error')).toBe('SERVER_ERROR');
  });

  it('returns UNKNOWN for unrecognized messages', () => {
    expect(parseRateLimitReason('something weird happened')).toBe('UNKNOWN');
  });
});

describe('isUsageLimitError', () => {
  it('detects persistent usage-limit messages that need credential switch', () => {
    expect(isUsageLimitError('usage limit reached')).toBe(true);
    expect(isUsageLimitError('quota exceeded')).toBe(true);
    expect(isUsageLimitError('exhausted your capacity')).toBe(true);
    expect(isUsageLimitError('quota will reset')).toBe(true);
    expect(isUsageLimitError('insufficient balance')).toBe(true);
  });

  it('returns false for transient rate-limit messages', () => {
    expect(isUsageLimitError('rate limit per minute')).toBe(false);
    expect(isUsageLimitError('overloaded')).toBe(false);
  });
});
