import { useInterfaceText } from '../InterfaceLanguage';
import { InterfaceLabel } from '../InterfaceLanguage';
import { useState, type ReactNode } from 'react';

type Activity = { id: string | number; date: string; category: string; content: ReactNode };

export function ActivityHistory({ items }: { items: Activity[] }) {
  const { localize } = useInterfaceText();

  const [category, setCategory] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const categories = [...new Set(items.map((item) => item.category))].sort();
  const visible = items.filter((item) => {
    const date = new Date(item.date).toLocaleDateString('sv-SE');
    return (
      (!category || item.category === category) && (!from || date >= from) && (!to || date <= to)
    );
  });
  return (
    <details className="panel panel-body">
      <summary className="text-button" style={{ cursor: 'pointer' }}>
        Änderungsverlauf anzeigen ({items.length})
      </summary>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBlock: 12 }}>
        <label>
          <InterfaceLabel label={localize('Von')} />{' '}
          <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label>
          <InterfaceLabel label={localize('Bis')} />{' '}
          <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        </label>
        <label>
          Aktivität{' '}
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">
              <InterfaceLabel label={localize('Alle')} />
            </option>
            {categories.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
      </div>
      {visible.length ? (
        <ul style={{ maxHeight: 320, overflowY: 'auto' }}>
          {visible.map((item) => (
            <li key={item.id}>{item.content}</li>
          ))}
        </ul>
      ) : (
        <p>Keine Aktivitäten für diese Auswahl.</p>
      )}
    </details>
  );
}
