import { useEffect } from 'react';

export const APP_TITLE_SUFFIX = 'AIIMS';
export const DEFAULT_PAGE_TITLE = 'AIIMS — Unlock Your AI Potential';

export const formatPageTitle = (pageName?: string | null): string =>
  pageName ? `${pageName} — ${APP_TITLE_SUFFIX}` : DEFAULT_PAGE_TITLE;

/** Sets a per-page browser tab title (QA BUG-016). Pass null/undefined for the default title. */
export const usePageTitle = (pageName?: string | null): void => {
  useEffect(() => {
    document.title = formatPageTitle(pageName);
  }, [pageName]);
};
