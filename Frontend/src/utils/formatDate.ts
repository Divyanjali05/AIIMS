type DateInput = string | number | Date | null | undefined;

const toDate = (value: DateInput): Date | null => {
  if (value === null || value === undefined || value === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** Unambiguous date with the month spelled out, e.g. "15 Dec 2026". */
export function formatDate(value: DateInput, fallback = '—'): string {
  const date = toDate(value);
  return date
    ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(
        date
      )
    : fallback;
}

/** Unambiguous date and time, e.g. "15 Dec 2026, 4:05 pm". */
export function formatDateTime(value: DateInput, fallback = '—'): string {
  const date = toDate(value);
  if (!date) return fallback;
  return `${formatDate(date)}, ${formatTime(date)}`;
}

/** Time of day, e.g. "4:05 pm". */
export function formatTime(value: DateInput, fallback = '—'): string {
  const date = toDate(value);
  return date
    ? new Intl.DateTimeFormat('en-GB', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).format(date)
    : fallback;
}

/** Short day label for charts, e.g. "15 Dec". */
export function formatDayMonth(value: DateInput, fallback = '—'): string {
  const date = toDate(value);
  return date
    ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(date)
    : fallback;
}
