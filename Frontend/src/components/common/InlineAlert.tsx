import React from 'react';
import { AlertCircle } from 'lucide-react';

/** Error message shown inside the dialog or form it belongs to. Renders nothing when empty. */
export const InlineAlert: React.FC<{ message: string | null; style?: React.CSSProperties }> = ({
  message,
  style,
}) =>
  message ? (
    <div
      role="alert"
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 8,
        padding: '10px 12px',
        borderRadius: 8,
        background: 'var(--aiims-card-rose-bg, #fee2e2)',
        border: '1px solid var(--aiims-card-rose-border, #fecaca)',
        color: 'var(--aiims-card-rose-text, #991b1b)',
        fontSize: 13,
        textAlign: 'left',
        ...style,
      }}
    >
      <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
      <span style={{ overflowWrap: 'anywhere' }}>{message}</span>
    </div>
  ) : null;
