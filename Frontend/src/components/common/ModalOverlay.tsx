import React, { useRef } from 'react';
import { useDialogBehavior } from './useDialogBehavior';

export interface ModalOverlayProps {
  onClose: () => void;
  /** Accessible name announced when the dialog opens. */
  label: string;
  children: React.ReactNode;
  /** Set while a request is running so Escape and backdrop clicks cannot hide its outcome. */
  busy?: boolean;
  /** Set to false for long forms, where a stray click outside would discard typed input. */
  closeOnBackdrop?: boolean;
  zIndex?: number;
  style?: React.CSSProperties;
}

const DOUBLE_CLICK_MS = 500;

/**
 * Backdrop and dialog semantics for panels that bring their own card layout.
 * Mount it only while the dialog is open. Use `Modal` when the standard header/body layout fits.
 */
export const ModalOverlay: React.FC<ModalOverlayProps> = ({
  onClose,
  label,
  children,
  busy = false,
  closeOnBackdrop = true,
  zIndex = 1100,
  style,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  // A drag that starts inside the card (selecting text) must not count as a backdrop click
  const pressedOnBackdrop = useRef(false);
  const openedAt = useRef(Date.now());
  const requestClose = () => {
    if (!busy) onClose();
  };
  useDialogBehavior(dialogRef, true, requestClose);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
      onMouseDown={(e) => {
        // The second click of a double-click on the opening button lands here; ignore it
        pressedOnBackdrop.current =
          e.target === e.currentTarget && Date.now() - openedAt.current > DOUBLE_CLICK_MS;
      }}
      onClick={(e) => {
        if (closeOnBackdrop && pressedOnBackdrop.current && e.target === e.currentTarget) {
          requestClose();
        }
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        boxSizing: 'border-box',
        outline: 'none',
        backgroundColor: 'rgba(15, 23, 42, 0.6)',
        ...style,
      }}
    >
      {children}
    </div>
  );
};
