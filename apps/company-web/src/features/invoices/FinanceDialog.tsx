import { useInterfaceText } from '../../InterfaceLanguage';
import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from '../../Icon';
export function FinanceDialog({
  title,
  description,
  busy = false,
  onClose,
  children,
}: {
  title: string;
  description: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { localize } = useInterfaceText();

  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    return () => {
      ref.current?.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="finance-dialog"
      aria-labelledby="finance-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header className="finance-dialog-head">
        <div>
          <h2 id="finance-dialog-title">{title}</h2>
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
