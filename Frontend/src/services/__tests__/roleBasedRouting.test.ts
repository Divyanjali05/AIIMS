/**
 * roleBasedRouting.test.ts
 * ============================================================================
 * Unit verification of role normalization & strict role-based portal routing:
 *  1. Authenticated Admin -> /staff/admin (never /home or /staff/queue)
 *  2. Authenticated Evaluator -> /staff/queue (never /home or /staff/admin)
 *  3. Authenticated User (Student/Entrepreneur -> role 'learner') -> /home (never /staff/*)
 *  4. Refresh on /staff/admin keeps Admin at /staff/admin
 *  5. Direct /home navigation while Admin redirects to /staff/admin
 *  6. Stale lastActiveTab ('home') or email pattern ('admin@...') never overrides verified role
 *  7. Spoofed / invalid role values ('super_admin', 'Student', '') safely downgrade to 'learner'
 */

import { describe, it, expect } from 'vitest';
import {
  normalizeSystemRole,
  getDefaultPortalPath,
  getDefaultPortalTab,
  resolveAuthenticatedRoute,
} from '../../utils/roleRouting';

const mapPathToTab = (path: string): string => {
  const clean = path.toLowerCase().replace(/^\/+|\/+$/g, '');
  if (!clean || clean === 'index.html') return 'home';
  if (clean.startsWith('staff/review/') || clean.startsWith('staff/learner/')) return clean;
  if (
    clean === 'staff/queue' ||
    clean === 'staff/dashboard' ||
    clean === 'staff/prompts' ||
    clean === 'staff/history'
  ) {
    return 'staff/queue';
  }
  if (clean === 'staff/admin') return 'staff/admin';
  if (clean === 'staff/login') return 'staff/login';
  if (clean === 'staff') return 'staff';
  return clean;
};

const mapTabToPath = (tab: string): string => {
  if (tab.startsWith('staff/')) return `/${tab}`;
  if (tab === 'staff') return '/staff/queue';
  return `/${tab}`;
};

describe('Role-Based Login Redirection & Portal Separation', () => {
  it('1. Normalizes strictly the 3 canonical system roles and rejects elevated spoofing', () => {
    expect(normalizeSystemRole('admin')).toBe('admin');
    expect(normalizeSystemRole('ADMIN')).toBe('admin');
    expect(normalizeSystemRole('evaluator')).toBe('evaluator');
    expect(normalizeSystemRole('learner')).toBe('learner');
    expect(normalizeSystemRole('super_admin')).toBe('learner');
    expect(normalizeSystemRole('Student')).toBe('learner');
    expect(normalizeSystemRole('Entrepreneur')).toBe('learner');
    expect(normalizeSystemRole(undefined)).toBe('learner');
    expect(normalizeSystemRole(null)).toBe('learner');
  });

  it('2. Maps default destinations accurately for Admin, Evaluator, and User', () => {
    expect(getDefaultPortalPath('admin')).toBe('/staff/admin');
    expect(getDefaultPortalTab('admin')).toBe('staff/admin');

    expect(getDefaultPortalPath('evaluator')).toBe('/staff/queue');
    expect(getDefaultPortalTab('evaluator')).toBe('staff/queue');

    expect(getDefaultPortalPath('learner')).toBe('/home');
    expect(getDefaultPortalTab('learner')).toBe('home');
  });

  it('3. Admin login / auth routes always redirect directly to /staff/admin despite stale localStorage tab', () => {
    for (const startPath of ['/', '/login', '/register', '/staff/login', '/staff', '/home']) {
      const res = resolveAuthenticatedRoute({
        currentPath: startPath,
        role: 'admin',
        intendedRoute: 'home',
        lastActiveTab: 'home',
        mapPathToTab,
        mapTabToPath,
      });
      expect(res.targetPath).toBe('/staff/admin');
      expect(res.targetTab).toBe('staff/admin');
      expect(res.redirected).toBe(true);
    }
  });

  it('4. Refreshing /staff/admin as Admin stays in /staff/admin without redirecting', () => {
    const res = resolveAuthenticatedRoute({
      currentPath: '/staff/admin',
      role: 'admin',
      intendedRoute: null,
      lastActiveTab: 'home',
      mapPathToTab,
      mapTabToPath,
    });
    expect(res.targetPath).toBe('/staff/admin');
    expect(res.targetTab).toBe('staff/admin');
    expect(res.redirected).toBe(false);
  });

  it('5. Admin opening learner curriculum routes or evaluator queue is forced back to /staff/admin', () => {
    for (const blockedPath of [
      '/home',
      '/assessment',
      '/clarity',
      '/wallet',
      '/credits',
      '/staff/queue',
      '/catalog',
    ]) {
      const res = resolveAuthenticatedRoute({
        currentPath: blockedPath,
        role: 'admin',
        mapPathToTab,
        mapTabToPath,
      });
      expect(res.targetPath).toBe('/staff/admin');
      expect(res.targetTab).toBe('staff/admin');
      expect(res.redirected).toBe(true);
    }
  });

  it('6. Evaluator is directed to /staff/queue and blocked from /home and /staff/admin', () => {
    for (const path of ['/', '/login', '/home', '/staff', '/staff/login', '/staff/admin']) {
      const res = resolveAuthenticatedRoute({
        currentPath: path,
        role: 'evaluator',
        lastActiveTab: 'home',
        mapPathToTab,
        mapTabToPath,
      });
      expect(res.targetPath).toBe('/staff/queue');
      expect(res.targetTab).toBe('staff/queue');
      expect(res.redirected).toBe(true);
    }

    const validEval = resolveAuthenticatedRoute({
      currentPath: '/staff/review/sub-123',
      role: 'evaluator',
      mapPathToTab,
      mapTabToPath,
    });
    expect(validEval.redirected).toBe(false);
    expect(validEval.targetPath).toBe('/staff/review/sub-123');
  });

  it('7. Learner (Student/Entrepreneur) lands on /home and is blocked from /staff/admin and /staff/*', () => {
    const loginLanding = resolveAuthenticatedRoute({
      currentPath: '/login',
      role: 'learner',
      intendedRoute: 'staff/admin',
      lastActiveTab: 'staff/admin',
      mapPathToTab,
      mapTabToPath,
    });
    expect(loginLanding.targetPath).toBe('/home');
    expect(loginLanding.targetTab).toBe('home');

    for (const staffPath of [
      '/staff',
      '/staff/login',
      '/staff/admin',
      '/staff/queue',
      '/catalog',
    ]) {
      const blocked = resolveAuthenticatedRoute({
        currentPath: staffPath,
        role: 'learner',
        mapPathToTab,
        mapTabToPath,
      });
      expect(blocked.targetPath).toBe('/home');
      expect(blocked.targetTab).toBe('home');
      expect(blocked.redirected).toBe(true);
    }
  });

  it('8. Session switch: stale admin activeTab cannot elevate subsequent learner session', () => {
    const studentLoginAfterAdmin = resolveAuthenticatedRoute({
      currentPath: '/',
      role: 'learner',
      intendedRoute: null,
      lastActiveTab: 'staff/admin',
      mapPathToTab,
      mapTabToPath,
    });
    expect(studentLoginAfterAdmin.targetPath).toBe('/home');
    expect(studentLoginAfterAdmin.targetTab).toBe('home');
  });
});
