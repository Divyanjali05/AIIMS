/**
 * Addresses of the evaluator portal. The sidebar, header, top tabs and page headings all read the
 * current section from here, so they cannot disagree about where the evaluator is.
 */
export type EvaluatorTab = 'dashboard' | 'users' | 'prompts' | 'history' | 'notifications';
export type EvaluatorModule = 'all' | 'CLARITY' | 'FOCUS';
export type SubmissionStatus = 'all' | 'pending' | 'reviewed';

export type EvaluatorNavId =
  | 'dashboard'
  | 'users'
  | 'pending'
  | 'submissions'
  | 'clarity'
  | 'focus'
  | 'history'
  | 'notifications';

export interface EvaluatorSection {
  /** Top tab of the workspace. */
  tab: EvaluatorTab;
  /** Highlighted sidebar item. */
  navId: EvaluatorNavId;
  /** Name shown in the header, the page breadcrumb and the page heading. */
  label: string;
}

/** Own address of each workspace tab, so a section survives reload and can be bookmarked. */
export const EVALUATOR_TAB_PATH: Record<EvaluatorTab, string> = {
  dashboard: '/staff/queue',
  users: '/staff/users',
  prompts: '/staff/prompts',
  history: '/staff/history',
  notifications: '/staff/notifications',
};

const SECTION_PATH = /^\/staff\/(queue|dashboard|users|prompts|history|notifications)\/?$/;
const DETAIL_PATH = /^\/staff\/(learner|review)\/[^/]+\/?$/;

const splitAddress = (address: string): { path: string; params: URLSearchParams } => {
  const [path, query = ''] = address.split('#')[0].split('?');
  return { path: path.toLowerCase(), params: new URLSearchParams(query) };
};

/** True when the address is a page of the evaluator portal. */
export const isEvaluatorPath = (address: string): boolean => {
  const { path } = splitAddress(address);
  return SECTION_PATH.test(path) || DETAIL_PATH.test(path);
};

export const parseEvaluatorModule = (value: string | null): EvaluatorModule => {
  const upper = (value || '').toUpperCase();
  return upper === 'CLARITY' || upper === 'FOCUS' ? upper : 'all';
};

export const parseSubmissionStatus = (value: string | null): SubmissionStatus => {
  const lower = (value || '').toLowerCase();
  return lower === 'pending' || lower === 'reviewed' ? lower : 'all';
};

/** Section for a submissions list filtered by status and module. */
export const getSubmissionsSection = (
  status: SubmissionStatus,
  module: EvaluatorModule
): EvaluatorSection => {
  if (module !== 'all') {
    const name = module === 'CLARITY' ? 'Clarity' : 'Focus';
    const prefix = status === 'pending' ? 'Pending ' : status === 'reviewed' ? 'Completed ' : '';
    return {
      tab: 'prompts',
      navId: module === 'CLARITY' ? 'clarity' : 'focus',
      label: `${prefix}${name} Reviews`,
    };
  }
  if (status === 'pending') return { tab: 'prompts', navId: 'pending', label: 'Pending Reviews' };
  return {
    tab: 'prompts',
    navId: 'submissions',
    label: status === 'reviewed' ? 'Reviewed Submissions' : 'All Submissions',
  };
};

/** Resolves the section an address shows. Unknown tabs open the dashboard. */
export const getEvaluatorSection = (address: string): EvaluatorSection => {
  const { path, params } = splitAddress(address);
  if (path.startsWith('/staff/review/')) {
    return { tab: 'prompts', navId: 'submissions', label: 'Submission Evaluation' };
  }
  if (path.startsWith('/staff/learner/')) {
    return { tab: 'users', navId: 'users', label: 'Student Submission History' };
  }

  const pathTab = SECTION_PATH.exec(path)?.[1] || '';
  const requested = (params.get('tab') || (pathTab === 'queue' ? '' : pathTab)).toLowerCase();
  switch (requested) {
    case 'users':
    case 'students':
    case 'learners':
      return { tab: 'users', navId: 'users', label: 'Student Directory' };
    case 'prompts':
    case 'submissions':
    case 'reviews':
      return getSubmissionsSection(
        parseSubmissionStatus(params.get('status')),
        parseEvaluatorModule(params.get('module'))
      );
    case 'pending':
      return getSubmissionsSection('pending', parseEvaluatorModule(params.get('module')));
    case 'history':
    case 'review-history':
      return { tab: 'history', navId: 'history', label: 'Review History' };
    case 'notifications':
      return { tab: 'notifications', navId: 'notifications', label: 'Notifications' };
    default:
      return { tab: 'dashboard', navId: 'dashboard', label: 'Evaluator Dashboard' };
  }
};

/** True when repeating a failed request can help: no answer, timeout, rate limit or server error. */
export const isRetryableStatus = (status?: number): boolean =>
  !status || status === 408 || status === 429 || status >= 500;

/** Longest search term the lists accept. The API cuts longer terms to the same length. */
export const SEARCH_MAX_LENGTH = 100;

export const PAGE_SIZES = [25, 50, 100] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
export const USER_SORTS = ['newest', 'highest_pending', 'most_submissions', 'name'] as const;
export type UserSort = (typeof USER_SORTS)[number];
export const PROMPT_SORTS = ['newest', 'oldest', 'score_desc'] as const;
export type PromptSort = (typeof PROMPT_SORTS)[number];
export type HistoryStatus = 'completed' | 'all' | 'revision_requested';

/** Returns the value when it is one of the allowed ones, otherwise the first allowed value. */
export const parseOption = <T extends string>(value: string | null, allowed: readonly T[]): T =>
  allowed.find((option) => option === (value || '').toLowerCase()) ?? allowed[0];

export const parsePageSize = (value: string | null): PageSize =>
  PAGE_SIZES.find((size) => String(size) === value) ?? PAGE_SIZES[0];

export interface EvaluatorListQuery {
  status?: string;
  module?: string;
  accountStatus?: string;
  search?: string;
  sort?: string;
  limit?: number;
  page?: number;
}

/**
 * Address of a workspace tab with its filters. Default values are left out, so an address
 * without parameters and a reset list are the same page.
 */
export const getEvaluatorListPath = (tab: EvaluatorTab, query: EvaluatorListQuery = {}): string => {
  const params = new URLSearchParams();
  const add = (key: string, value: string | number | undefined, defaultValue: string | number) => {
    if (value !== undefined && value !== '' && value !== defaultValue) {
      params.set(key, String(value));
    }
  };
  add('status', query.status, tab === 'history' ? 'completed' : 'all');
  add('module', query.module, 'all');
  add('accountStatus', query.accountStatus, 'all');
  add('search', query.search?.trim(), '');
  add('sort', query.sort, 'newest');
  add('limit', query.limit, PAGE_SIZES[0]);
  add('page', query.page, 1);
  const search = params.toString();
  return search ? `${EVALUATOR_TAB_PATH[tab]}?${search}` : EVALUATOR_TAB_PATH[tab];
};

/** Latest Students list among the addresses visited, so "Back to Students" restores its filters. */
export const getLastStudentsPath = (visited: readonly string[]): string => {
  for (let i = visited.length - 1; i >= 0; i -= 1) {
    const { path } = splitAddress(visited[i]);
    if (!DETAIL_PATH.test(path) && getEvaluatorSection(visited[i]).tab === 'users') {
      return visited[i];
    }
  }
  return EVALUATOR_TAB_PATH.users;
};

/**
 * Where a submission review was opened from, for its breadcrumb: a student's page, or a list
 * such as All Submissions. Null when the visit history does not say.
 */
export type ReviewOrigin =
  { kind: 'learner' } | { kind: 'section'; path: string; label: string; tab: EvaluatorTab };

export const getReviewOrigin = (visited: readonly string[]): ReviewOrigin | null => {
  for (let i = visited.length - 1; i >= 0; i -= 1) {
    const { path } = splitAddress(visited[i]);
    if (path.startsWith('/staff/review/')) continue;
    if (path.startsWith('/staff/learner/')) return { kind: 'learner' };
    if (!SECTION_PATH.test(path)) return null;
    const section = getEvaluatorSection(visited[i]);
    return { kind: 'section', path: visited[i], label: section.label, tab: section.tab };
  }
  return null;
};

export interface FailedRead {
  status?: number;
  error?: string;
  retryAfterSeconds?: number;
}

/** What to tell an evaluator when something could not be loaded, e.g. "The student list". */
export const getLoadErrorMessage = (
  failure: FailedRead | null | undefined,
  subject: string
): string => {
  const status = failure?.status;
  if (status === 429) {
    const minutes = Math.ceil(Number(failure?.retryAfterSeconds) / 60);
    const wait =
      minutes > 0 ? `about ${minutes} minute${minutes === 1 ? '' : 's'}` : 'a few minutes';
    return `You've made a lot of requests. Try again in ${wait}.`;
  }
  if (!status) return `${subject} could not be loaded. Check your connection and try again.`;
  if (isRetryableStatus(status)) {
    return `${subject} could not be loaded because the server had a problem. Try again shortly.`;
  }
  return failure?.error || `${subject} could not be loaded.`;
};

const POLL_INTERVAL_MS = 60_000;
const MAX_POLL_INTERVAL_MS = 15 * 60_000;

/** Wait before the next pending-count read: doubles per failure and never undercuts Retry-After. */
export const getPendingPollDelay = (failures: number, retryAfterSeconds = 0): number =>
  Math.max(
    Math.min(POLL_INTERVAL_MS * 2 ** failures, MAX_POLL_INTERVAL_MS),
    (Number(retryAfterSeconds) || 0) * 1000
  );

/** Empty Review History text for the selected status, with or without other filters. */
export const getHistoryEmptyCopy = (
  status: HistoryStatus,
  isFiltered: boolean
): { title: string; hint: string } => {
  const name =
    status === 'completed'
      ? 'completed reviews'
      : status === 'revision_requested'
        ? 'revision requests'
        : 'evaluated submissions';
  if (isFiltered) {
    return {
      title: `No ${name} match your filters`,
      hint: 'Try a different search term or module.',
    };
  }
  const hint = {
    completed: 'Reviews appear here once you finalize them.',
    revision_requested: 'Submissions you send back to students for changes appear here.',
    all: 'Finalized reviews and revision requests appear here.',
  }[status];
  return { title: `No ${name} yet`, hint };
};
