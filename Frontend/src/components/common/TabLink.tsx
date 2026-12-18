import React from 'react';
import { mapTabToPath } from '../../utils/tabRoutes';

export interface TabLinkProps extends Omit<
  React.AnchorHTMLAttributes<HTMLAnchorElement>,
  'href' | 'onClick'
> {
  tab: string;
  onNavigate: () => void;
}

/**
 * In-app navigation as a real link: a plain click navigates without a page load, while
 * middle-click, Ctrl/Cmd-click and "Open in new tab" keep their normal browser behaviour.
 */
export const TabLink: React.FC<TabLinkProps> = ({ tab, onNavigate, style, children, ...rest }) => (
  <a
    {...rest}
    href={mapTabToPath(tab)}
    onClick={(e) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      onNavigate();
    }}
    style={{ textDecoration: 'none', ...style }}
  >
    {children}
  </a>
);
