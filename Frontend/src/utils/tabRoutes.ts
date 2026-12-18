/** Maps an in-app tab id to its URL path. */
export const mapTabToPath = (tab: string): string => {
  if (tab === 'privacy') return '/privacy';
  if (tab === 'terms') return '/terms';
  if (tab === 'refunds') return '/refunds';
  if (tab.startsWith('staff/')) return `/${tab}`;
  if (tab === 'staff') return '/staff/queue';
  if (tab === 'home') return '/home';
  if (tab === 'catalog') return '/catalog';
  if (tab === 'solver') return '/problem-solver';
  if (tab === 'settings') return '/profile';
  if (tab === 'mentor') return '/improve';
  if (tab === 'investigation') return '/investigation';
  if (tab === 'insights') return '/growth-insights';
  if (tab === 'submissions') return '/submissions';
  if (tab === 'results') return '/results';
  if (tab === 'hero') return '/hero';
  return `/${tab}`;
};
