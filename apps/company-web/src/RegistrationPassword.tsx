import { useState, type ComponentProps } from 'react';

type RegistrationPasswordProps = Omit<ComponentProps<'input'>, 'type'> & {
  id: string;
  fieldLabel: string;
};

export function RegistrationPassword({ fieldLabel, ...props }: RegistrationPasswordProps) {
  const [visible, setVisible] = useState(false);
  const action = visible ? 'Passwort verbergen' : 'Passwort anzeigen';
  return (
    <div className="registration-password">
      <input {...props} type={visible ? 'text' : 'password'} />
      <button
        type="button"
        className="registration-password-toggle"
        aria-label={action + ': ' + fieldLabel}
        aria-controls={props.id}
        aria-pressed={visible}
        title={action}
        onClick={() => setVisible((value) => !value)}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3" />
          {visible && <path d="m3 3 18 18" />}
        </svg>
      </button>
    </div>
  );
}
