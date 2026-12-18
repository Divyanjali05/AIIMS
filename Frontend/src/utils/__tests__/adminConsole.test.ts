import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildAdminPath, parseAdminPath, type AdminTab } from '../adminRoutes';
import { formatDate, formatDateTime } from '../formatDate';

describe('admin console routes', () => {
  it('opens every section and sub-tab from its own address', () => {
    const routes: Array<[AdminTab, string]> = [
      ['learners', ''],
      ['evaluators', ''],
      ['clarityCourses', ''],
      ['focusSets', 'dashboard'],
      ['focusSets', 'sets'],
      ['focusSets', 'editor'],
      ['focusSets', 'import'],
      ['assignments', 'questionBank'],
      ['submissions', ''],
      ['tools', 'catalog'],
      ['tools', 'inferred'],
      ['tools', 'domains'],
      ['settings', 'audit'],
      ['recycleBin', ''],
    ];
    routes.forEach(([tab, subTab]) => {
      expect(parseAdminPath(buildAdminPath(tab, subTab))).toEqual({ tab, subTab });
    });
    const addresses = routes.map(([tab, subTab]) => buildAdminPath(tab, subTab));
    expect(new Set(addresses).size).toBe(addresses.length);
  });

  it('treats the console root as the overview and ignores trailing slashes and queries', () => {
    expect(parseAdminPath('/staff/admin')).toEqual({ tab: 'overview', subTab: '' });
    expect(parseAdminPath('/staff/admin/students/?x=1')).toEqual({ tab: 'learners', subTab: '' });
  });

  it('reports unknown addresses instead of falling back to the overview', () => {
    ['/staff/admin/nope', '/staff/admin/tools/nope', '/staff/admin/tools/domains/extra', '/home']
      .map(parseAdminPath)
      .forEach((route) => expect(route).toBeNull());
  });
});

describe('admin dates', () => {
  it('spells out the month so day and month cannot be confused', () => {
    expect(formatDate(new Date(2026, 11, 3))).toBe('3 Dec 2026');
    expect(formatDateTime(new Date(2026, 11, 3, 16, 5))).toMatch(/^3 Dec 2026, 4:05\s?pm$/i);
  });

  it('shows a placeholder for missing or invalid dates', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate('not a date')).toBe('—');
    expect(formatDateTime(undefined, 'Never')).toBe('Never');
  });
});

describe('admin reads', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends one request when several views load the same admin data together', async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ success: true, staff: [{ id: 's1' }] }))
    );
    vi.stubGlobal('fetch', fetchMock);
    const { apiClient } = await import('../../api/client');

    const results = await Promise.all([apiClient.adminListStaff(), apiClient.adminListStaff()]);
    expect(results.map((r) => r.staff)).toEqual([[{ id: 's1' }], [{ id: 's1' }]]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // A later load is a fresh request, so refreshed data is never stale
    await apiClient.adminListStaff();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
