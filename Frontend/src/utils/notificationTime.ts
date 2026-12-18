import { formatDate } from './formatDate';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Resolves when a notification was created. Older records stored "Just now" instead of a date. */
const resolveCreatedAt = (timestamp?: string, id?: string): number | null => {
  const parsed = timestamp ? Date.parse(timestamp) : NaN;
  if (!Number.isNaN(parsed)) return parsed;
  // Client-created ids end with the creation time, e.g. notif-assessment-1718000000000
  const match = (id || '').match(/(\d{13})(?!.*\d{13})/);
  return match ? Number(match[1]) : null;
};

export const formatNotificationTime = (
  timestamp?: string,
  id?: string,
  now: number = Date.now()
): string => {
  const createdAt = resolveCreatedAt(timestamp, id);
  if (createdAt === null) return 'Earlier';
  const age = now - createdAt;
  if (age < MINUTE) return 'Just now';
  if (age < HOUR) return `${Math.floor(age / MINUTE)}m ago`;
  if (age < DAY) return `${Math.floor(age / HOUR)}h ago`;
  if (age < 7 * DAY) return `${Math.floor(age / DAY)}d ago`;
  return formatDate(createdAt);
};
