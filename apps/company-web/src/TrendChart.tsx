import { useInterfaceText } from './InterfaceLanguage';
import { InterfaceLabel } from './InterfaceLanguage';
import { useRef } from 'react';
import './overview-analysis.css';
export type ProjectSummary = {
  id: string;
  name: string;
  currency: string;
  amount: number | null;
  budget: number | null;
  start: string | null;
  finish: string | null;
  days: number | null;
};
export type AbsenceDay = { id: string; name: string; day: string; vacation: number; sick: number };
export type CompanyCharts = {
  projects: ProjectSummary[] | null;
  absences: AbsenceDay[] | null;
  staff: { status: string; value: number }[] | null;
  leave: { month: string; value: number }[] | null;
};
type Series = { label: string; values: number[] };
export function TrendChart({
  title,
  labels,
  series,
  description,
  compact = false,
}: {
  compact?: boolean;
  title: string;
  labels: string[];
  series: Series[];
  description: string;
}) {
  const { language: interfaceLocale, localize } = useInterfaceText();

  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const columnWidth = compact && labels.length <= 12 ? (series.length === 1 ? 32 : 39) : 54;
  const dialog = useRef<HTMLDialogElement>(null);
  const content = (
    <>
      <p className="analysis-muted">{description}</p>
      {!labels.length ? (
        <p>Noch keine Daten vorhanden.</p>
      ) : (
        <>
          <div className="trend-scroll" tabIndex={0}>
            <div className="trend-plot" style={{ minWidth: labels.length * columnWidth }}>
              {labels.map((label, i) => (
                <div className="trend-column" key={i}>
                  <div className="trend-bars">
                    {series.map((s, k) => (
                      <div
                        key={s.label}
                        className={'trend-stick tone-' + k}
                        style={{ height: ((s.values[i] ?? 0) / max) * 78 + '%' }}
                        title={label + ' · ' + s.label + ': ' + s.values[i]}
                      >
                        <span>{s.values[i]?.toLocaleString(interfaceLocale)}</span>
                      </div>
                    ))}
                  </div>
                  <small>{label}</small>
                </div>
              ))}
            </div>
          </div>
          {series.length > 1 && (
            <div className="trend-legend">
              {series.map((s, i) => (
                <span key={s.label}>
                  <i className={'tone-' + i} />
                  {s.label}
                </span>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
  if (!compact)
    return (
      <section className="analysis-card">
        <h2>{title}</h2>
        {content}
      </section>
    );
  return (
    <section className="analysis-card chart-preview">
      <h2>{title}</h2>
      {content}
      <button
        className="chart-expand"
        aria-label={title + ' vergrößern'}
        onClick={() => dialog.current?.showModal()}
      >
        Vergrößern ↗
      </button>
      <dialog ref={dialog} className="chart-dialog" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button className="button" onClick={() => dialog.current?.close()}>
            <InterfaceLabel label={localize('Schließen')} />
          </button>
        </header>
        {content}
      </dialog>
    </section>
  );
}
