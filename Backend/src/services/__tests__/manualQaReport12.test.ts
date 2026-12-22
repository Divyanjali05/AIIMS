/**
 * Regression tests for the retest report of 22 Dec 2026 (round 12).
 */
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import express from 'express';
import type { Request } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  clearRateLimitStore,
  emailAddressCheckRateLimiter,
  emailAvailabilityRateLimiter,
  emailCheckAddressKey,
  EMAIL_CHECKS_PER_ADDRESS,
  EMAIL_CHECKS_PER_NETWORK,
} from '../../middleware/rateLimit.middleware';

describe('QA report 12 BUG-042: repeated email checks are limited', () => {
  let server: Server;
  let base = '';

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.post(
      '/auth/email-available',
      emailAvailabilityRateLimiter,
      emailAddressCheckRateLimiter,
      (_req, res) => res.json({ success: true, available: false })
    );
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
  beforeEach(() => clearRateLimitStore());

  const check = (email: string) =>
    fetch(`${base}/auth/email-available`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });

  it('keys the address check on the normalised email', () => {
    const req = { body: { email: '  Someone@Example.COM ' }, headers: {}, ip: '1.2.3.4' };
    expect(emailCheckAddressKey(req as unknown as Request)).toBe('email:someone@example.com');
  });

  it('stops the same address after a few checks, while other addresses still work', async () => {
    for (let i = 0; i < EMAIL_CHECKS_PER_ADDRESS; i += 1) {
      expect((await check('taken@example.com')).status).toBe(200);
    }
    const blocked = await check('TAKEN@example.com');
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).code).toBe('RATE_LIMIT_EXCEEDED');
    expect((await check('other@example.com')).status).toBe(200);
  });

  it('limits one network across many addresses', async () => {
    for (let i = 0; i < EMAIL_CHECKS_PER_NETWORK; i += 1) {
      expect((await check(`user${i}@example.com`)).status).toBe(200);
    }
    expect((await check('one-more@example.com')).status).toBe(429);
  });
});
