import { describe, it, expect, vi } from 'vitest';
import { assertPreviewDatabaseIsolated, validateStartupConfig } from '../../config/env';

/**
 * A preview deployment must refuse to start when its database is the production one,
 * before the server connects, seeds or writes anything.
 */
const PROD_HOST = 'ep-prod-123456-pooler.ap-southeast-1.aws.neon.tech';
const prodUrl = `postgresql://user:pass@${PROD_HOST}/neondb?sslmode=require`;
const branchUrl =
  'postgresql://user:pass@ep-preview-987654-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require';

describe('Preview database guard', () => {
  it('does nothing outside preview deployments', () => {
    expect(() =>
      assertPreviewDatabaseIsolated({ VERCEL_ENV: 'production', DATABASE_URL: prodUrl })
    ).not.toThrow();
    expect(() => assertPreviewDatabaseIsolated({ DATABASE_URL: prodUrl })).not.toThrow();
  });

  it('refuses a preview whose DATABASE_URL is the production host', () => {
    expect(() =>
      assertPreviewDatabaseIsolated({
        VERCEL_ENV: 'preview',
        PRODUCTION_DATABASE_HOST: PROD_HOST,
        DATABASE_URL: prodUrl,
      })
    ).toThrow(/points at the production database/);
  });

  it('treats the pooled and direct Neon hosts of one database as the same', () => {
    expect(() =>
      assertPreviewDatabaseIsolated({
        VERCEL_ENV: 'preview',
        PRODUCTION_DATABASE_HOST: 'EP-PROD-123456.ap-southeast-1.aws.neon.tech',
        DATABASE_URL: prodUrl,
      })
    ).toThrow(/points at the production database/);
  });

  it('fails closed when the production host is not configured or the URL is unreadable', () => {
    expect(() =>
      assertPreviewDatabaseIsolated({ VERCEL_ENV: 'preview', DATABASE_URL: branchUrl })
    ).toThrow(/PRODUCTION_DATABASE_HOST/);
    expect(() =>
      assertPreviewDatabaseIsolated({
        VERCEL_ENV: 'preview',
        PRODUCTION_DATABASE_HOST: PROD_HOST,
        DATABASE_URL: 'not a url',
      })
    ).toThrow(/points at the production database/);
  });

  it('applies the same check to a local QA run that opts in', () => {
    expect(() =>
      assertPreviewDatabaseIsolated({
        REQUIRE_NON_PRODUCTION_DATABASE: 'true',
        NODE_ENV: 'development',
        PRODUCTION_DATABASE_HOST: PROD_HOST,
        DATABASE_URL: prodUrl,
      })
    ).toThrow(/points at the production database/);
    expect(() =>
      assertPreviewDatabaseIsolated({
        REQUIRE_NON_PRODUCTION_DATABASE: 'true',
        DATABASE_URL: branchUrl,
      })
    ).toThrow(/PRODUCTION_DATABASE_HOST/);
    expect(() =>
      assertPreviewDatabaseIsolated({
        REQUIRE_NON_PRODUCTION_DATABASE: 'true',
        PRODUCTION_DATABASE_HOST: PROD_HOST,
        DATABASE_URL: branchUrl,
      })
    ).not.toThrow();
  });

  it('allows a preview on a separate database branch', () => {
    expect(() =>
      assertPreviewDatabaseIsolated({
        VERCEL_ENV: 'preview',
        PRODUCTION_DATABASE_HOST: PROD_HOST,
        DATABASE_URL: branchUrl,
      })
    ).not.toThrow();
  });

  it('never prints the database URL or its credentials', () => {
    try {
      assertPreviewDatabaseIsolated({
        VERCEL_ENV: 'preview',
        PRODUCTION_DATABASE_HOST: PROD_HOST,
        DATABASE_URL: prodUrl,
      });
    } catch (err) {
      const message = (err as Error).message;
      expect(message).not.toContain('user:pass');
      expect(message).not.toContain(PROD_HOST);
    }
  });

  it('runs before the NODE_ENV check, so the Vercel entry stops before connecting', () => {
    expect(() =>
      validateStartupConfig({
        VERCEL_ENV: 'preview',
        NODE_ENV: 'development',
        PRODUCTION_DATABASE_HOST: PROD_HOST,
        DATABASE_URL: prodUrl,
      })
    ).toThrow(/points at the production database/);
  });

  it('stops the Vercel handler with 503 before the database is touched', async () => {
    vi.resetModules();
    const initDatabase = vi.fn();
    const runStartupMaintenance = vi.fn();
    const app = vi.fn();
    vi.doMock('../../server', () => ({ app, initDatabase, runStartupMaintenance }));
    const saved = { ...process.env };
    Object.assign(process.env, {
      VERCEL_ENV: 'preview',
      PRODUCTION_DATABASE_HOST: PROD_HOST,
      DATABASE_URL: prodUrl,
    });
    try {
      const { default: handler } = await import('../../../vercel/entry');
      const res: any = {
        statusCode: 0,
        body: null,
        status(code: number) {
          res.statusCode = code;
          return res;
        },
        json(body: unknown) {
          res.body = body;
          return res;
        },
      };
      await handler({} as never, res);
      expect(res.statusCode).toBe(503);
      expect(res.body).toMatchObject({ code: 'STARTUP_FAILED' });
      expect(initDatabase).not.toHaveBeenCalled();
      expect(runStartupMaintenance).not.toHaveBeenCalled();
      expect(app).not.toHaveBeenCalled();
    } finally {
      process.env = saved;
      vi.doUnmock('../../server');
      vi.resetModules();
    }
  });
});
