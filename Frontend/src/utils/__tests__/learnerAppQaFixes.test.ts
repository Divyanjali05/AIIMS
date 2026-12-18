import { describe, expect, it } from 'vitest';
import { getBreadcrumb, FEATURE_NAMES } from '../../config/featureNames';
import { getFeatureAccess } from '../../services/featureAccessService';
import { describeGap } from '../assessmentGaps';
import { formatNotificationTime } from '../notificationTime';
import { rankPaletteItems } from '../paletteSearch';
import { buildViewSearch, readViewParams } from '../viewParams';

describe('notification time', () => {
  const now = Date.parse('2026-12-14T12:00:00.000Z');

  it('shows the age of the notification', () => {
    expect(formatNotificationTime('2026-12-14T11:59:40.000Z', 'n', now)).toBe('Just now');
    expect(formatNotificationTime('2026-12-14T11:30:00.000Z', 'n', now)).toBe('30m ago');
    expect(formatNotificationTime('2026-12-14T00:00:00.000Z', 'n', now)).toBe('12h ago');
    expect(formatNotificationTime('2026-12-12T12:00:00.000Z', 'n', now)).toBe('2d ago');
  });

  it('recovers the time of older records that stored "Just now"', () => {
    const id = `notif-assessment-${now - 12 * 3600 * 1000}`;
    expect(formatNotificationTime('Just now', id, now)).toBe('12h ago');
    expect(formatNotificationTime('Just now', 'notif-welcome', now)).toBe('Earlier');
  });
});

describe('command palette search', () => {
  const items = [
    { title: 'My AI Profile', desc: 'Strengths, gap radar', category: 'Understand' },
    { title: 'AI Radar', desc: 'Market shifts', category: 'Discover' },
  ];

  it('ranks a title match above a description match', () => {
    expect(rankPaletteItems(items, 'radar').map((i) => i.title)).toEqual([
      'AI Radar',
      'My AI Profile',
    ]);
  });

  it('keeps the order for an empty query and drops non-matches', () => {
    expect(rankPaletteItems(items, ' ')).toEqual(items);
    expect(rankPaletteItems(items, 'zzz')).toEqual([]);
  });
});

describe('feature names', () => {
  it('uses the same name in navigation and on the locked page', () => {
    const state = {} as Parameters<typeof getFeatureAccess>[1];
    for (const id of ['wallet', 'solver', 'build', 'mentor', 'radar', 'relevance'] as const) {
      expect(getFeatureAccess(id, state).name).toBe(FEATURE_NAMES[id]);
    }
  });

  it('labels legal and unknown pages correctly in the breadcrumb', () => {
    expect(getBreadcrumb('privacy')).toEqual({ section: 'Legal', title: 'Privacy Policy' });
    expect(getBreadcrumb('nope').title).toBe('Page Not Found');
    expect(getBreadcrumb('constructor').title).toBe('Page Not Found');
  });
});

describe('view parameters', () => {
  it('round-trips a view and drops empty values', () => {
    const search = buildViewSearch({ stream: 'iot', course: 'c 1', level: undefined });
    expect(search).toBe('?stream=iot&course=c+1');
    expect(readViewParams(search)).toEqual({ stream: 'iot', course: 'c 1' });
    expect(buildViewSearch({})).toBe('');
  });
});

describe('assessment gap wording', () => {
  it('only says "unanswered" when there is no answer', () => {
    const gap = 'Q11: Question unanswered.';
    expect(describeGap(gap, { 11: 'ok' })).toBe('Q11: Answer needs more detail to be scored.');
    expect(describeGap(gap, { 11: '  ' })).toBe(gap);
    expect(describeGap(gap, {})).toBe(gap);
    expect(describeGap('Q3: Other reason', { 3: 'x' })).toBe('Q3: Other reason');
  });
});
