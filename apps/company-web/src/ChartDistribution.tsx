import { useId, type CSSProperties } from 'react';
import { useInterfaceText } from './InterfaceLanguage';
import './overview-analysis.css';

const tones = ['violet', 'teal', 'blue', 'amber', 'slate'] as const;
type Tone = (typeof tones)[number];

export function ChartDistribution({
  title,
  description,
  items,
}: {
  title: string;
  description: string;
  items: { label: string; value: number; tone?: Tone }[];
}) {
  const titleId = useId();
  const { language } = useInterfaceText();
  const count = new Intl.NumberFormat(language);
  const percent = new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 1 });
  const total = items.reduce((sum, item) => sum + Math.max(0, item.value), 0);
  let angle = 0;
  const rows = items.map((item, index) => {
    const tone = item.tone ?? tones[index % tones.length];
    const start = angle;
    angle += total ? (Math.max(0, item.value) / total) * 100 : 0;
    return { ...item, tone, start, end: angle };
  });
  const segments = rows
    .filter(({ start, end }) => end > start)
    .map(({ tone, start, end }) => `var(--chart-${tone}) ${start}% ${end}%`);

  return (
    <section className="analysis-card distribution" aria-labelledby={titleId}>
      <h2 id={titleId}>{title}</h2>
      <p className="analysis-muted">{description}</p>
      {items.length > 0 ? (
        <div className="distribution-body">
          <div
            className="distribution-ring"
            style={
              segments.length
                ? ({
                    '--distribution-fill': `conic-gradient(${segments.join(', ')})`,
                  } as CSSProperties)
                : undefined
            }
          >
            <div className="distribution-total">
              <strong>{count.format(total)}</strong>
              <span>{language === 'en' ? 'Total' : 'Gesamt'}</span>
            </div>
          </div>
          <ul className="distribution-legend">
            {rows.map(({ label, value, tone }, index) => (
              <li key={label + index}>
                <span className="distribution-color" data-tone={tone} aria-hidden="true" />
                <span>{label}</span>
                <strong>{count.format(value)}</strong>
                <small>{percent.format(total ? value / total : 0)}</small>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="analysis-empty">
          {language === 'en' ? 'No data yet.' : 'Noch keine Daten vorhanden.'}
        </p>
      )}
    </section>
  );
}
