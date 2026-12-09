import { useEffect, useState } from 'react';
import {
  industries,
  isListedIndustry,
  OTHER_INDUSTRY,
} from '../../../packages/api-client/industries';
import './industry-field.css';

export function IndustryField({
  id,
  name = 'industry',
  value,
  defaultValue = '',
  onChange,
  className = '',
  required = false,
}: {
  id: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  className?: string;
  required?: boolean;
}) {
  const [local, setLocal] = useState(defaultValue);
  const current = value ?? local;
  const [other, setOther] = useState(!!current && !isListedIndustry(current));
  useEffect(() => {
    if (current && !isListedIndustry(current)) setOther(true);
  }, [current]);
  function update(next: string) {
    setLocal(next);
    onChange?.(next);
  }
  return (
    <div className={'industry-field ' + className}>
      <label htmlFor={id}>
        Branche
        {required && (
          <span className="registration-required" aria-hidden="true">
            {' '}
            *
          </span>
        )}
      </label>
      <select
        id={id}
        required={required}
        value={other ? OTHER_INDUSTRY : current}
        onChange={(event) => {
          if (event.target.value === OTHER_INDUSTRY) {
            setOther(true);
            update('');
          } else {
            setOther(false);
            update(event.target.value);
          }
        }}
      >
        <option value="">Bitte wählen</option>
        {industries.map((industry) => (
          <option key={industry} value={industry}>
            {industry}
          </option>
        ))}
        <option value={OTHER_INDUSTRY}>Sonstige</option>
      </select>
      <input type="hidden" name={name} value={current.trim()} />
      {other && (
        <div className="industry-other">
          <label htmlFor={id + '-other'}>Branche angeben *</label>
          <input
            id={id + '-other'}
            value={current}
            onChange={(event) => update(event.target.value)}
            required
            maxLength={100}
            pattern={'.*\\S.*'}
            placeholder="Ihre Branche"
            autoComplete="off"
          />
        </div>
      )}
    </div>
  );
}
