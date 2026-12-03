import React, { useEffect, useRef } from 'react';

interface ModalDialogProps {
  isOpen: boolean;
  onClose?: () => void;
  /** Accessible title (used as aria-label when ariaLabelledBy is not provided) */
  ariaLabel?: string;
  ariaLabelledBy?: string;
  /** Allow light-dismiss (backdrop click / Escape). Set false for mandatory flows like password reset. */
  dismissible?: boolean;
  /** Additional classes applied to the inner dialog panel */
  panelClassName?: string;
  children: React.ReactNode;
}

/**
 * Accessible native <dialog> wrapper using showModal() for top-layer promotion,
 * built-in focus trapping, focus restoration, Escape handling, and light-dismiss.
 */
export const ModalDialog: React.FC<ModalDialogProps> = ({
  isOpen,
  onClose,
  ariaLabel,
  ariaLabelledBy,
  dismissible = true,
  panelClassName = 'max-w-md',
  children,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  const handleCancel = (e: React.SyntheticEvent<HTMLDialogElement>) => {
    if (!dismissible) {
      e.preventDefault();
      return;
    }
    onClose?.();
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (!dismissible) return;
    if (e.target === dialogRef.current) {
      onClose?.();
    }
  };

  if (!isOpen) return null;

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: dismissible ? 'any' : 'none' } as any)}
      aria-label={ariaLabelledBy ? undefined : ariaLabel}
      aria-labelledby={ariaLabelledBy}
      onCancel={handleCancel}
      onClick={handleBackdropClick}
      className="m-auto bg-transparent p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] max-w-full max-h-dvh overflow-visible backdrop:bg-slate-900/60 backdrop:backdrop-blur-xs open:animate-in open:fade-in open:duration-150"
    >
      <div
        className={`bg-white dark:bg-slate-900 text-slate-900 dark:text-white rounded-3xl w-full max-h-[90dvh] overflow-y-auto overscroll-contain shadow-2xl border border-slate-200 dark:border-slate-800 relative ${panelClassName}`}
      >
        {children}
      </div>
    </dialog>
  );
};
