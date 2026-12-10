import { useInterfaceText } from '../../InterfaceLanguage';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Icon } from '../../Icon';
export function FinanceDialog({
  title,
  description,
  busy = false,
  wide = false,
  onClose,
  children,
}: {
  title: string;
  description: string;
  busy?: boolean;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { localize } = useInterfaceText();

  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? 'finance-dialog finance-dialog-wide' : 'finance-dialog'}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header className="finance-dialog-head">
        <div>
          <h2 id={titleId}>{title}</h2>
          <p>{description}</p>
        </div>
        <button
          type="button"
          className="finance-icon-button"
          aria-label={localize('Schließen')}
          disabled={busy}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </header>
      {children}
    </dialog>
  );
}
