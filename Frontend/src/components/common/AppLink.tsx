import React from 'react';

export interface AppLinkProps extends Omit<
  React.AnchorHTMLAttributes<HTMLAnchorElement>,
  'href' | 'onClick'
> {
  href: string;
  onNavigate: (href: string) => void;
}

/**
 * Path-based counterpart of TabLink: a plain click navigates without a page load, while
 * middle-click, Ctrl/Cmd-click and "Open in new tab" keep their normal browser behaviour.
 * Clicks stay inside the link, so it can sit in a clickable table row.
 */
export const AppLink = React.forwardRef<HTMLAnchorElement, AppLinkProps>(
  ({ href, onNavigate, style, children, ...rest }, ref) => (
    <a
      {...rest}
      ref={ref}
      href={href}
      onClick={(e) => {
        e.stopPropagation();
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onNavigate(href);
      }}
      style={{ textDecoration: 'none', ...style }}
    >
      {children}
    </a>
  )
);
AppLink.displayName = 'AppLink';
