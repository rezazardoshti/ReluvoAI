import { useEffect, useState } from 'react';
import { api } from './api';
import './operations.css';

type Capacity = { used: number; total: number };
type Problem = 'missing' | 'timeout' | 'failed' | 'invalid';
type Operations = {
  server: {
    latest: {
      at: number;
      cpu: number | null;
      cores: number;
      load: number;
      uptime: number;
      ram: Capacity;
      swap: Capacity | null;
      disk: Capacity | null;
    } | null;
    history: { at: number; cpu: number; ram: number }[];
  };
  ocr: {
    engines: {
      id: string;
      label: string;
      state: 'pending' | 'available' | 'unavailable';
      reason: Problem | null;
      checkedAt: number | null;
      lastSuccess: number | null;
      latencyMs: number | null;
      attempts: number;
      success: number;
      averageMs: number | null;
    }[];
    incidents: {
      at: number;
      engine: string;
      event: 'unavailable' | 'recovered' | 'fallback';
      reason?: Problem;
    }[];
    lastUsed: { engine: string; at: number } | null;
  };
};
const reasons: Record<Problem, string> = {
  missing: 'Laufzeit oder Sprachdaten fehlen',
  timeout: 'Zeitlimit überschritten',
  failed: 'Erkennung fehlgeschlagen',
  invalid: 'Testtext falsch erkannt',
};
const eventLabels = {
  unavailable: 'Ausfall erkannt',
  recovered: 'Wieder verfügbar',
  fallback: 'Ersatz aktiviert',
};
const statusLabels = {
  pending: 'Prüfung steht aus',
  available: 'Verfügbar',
  unavailable: 'Ausgefallen',
};
const number = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'medium' });
const percent = (n: number) => Math.round(n) + ' %';
const memoryText = (n: number) =>
  n >= 1024 ** 3 ? number.format(n / 1024 ** 3) + ' GiB' : number.format(n / 1024 ** 2) + ' MiB';
const duration = (ms: number) => (ms >= 1000 ? number.format(ms / 1000) + ' s' : ms + ' ms');

function Meter({ title, use, detail }: { title: string; use: number | null; detail: string }) {
  return (
    <div className="ops-meter">
      <span>{title}</span>
      <strong>{use === null ? '—' : percent(use)}</strong>
      {use !== null && (
        <meter aria-label={title} min={0} max={100} low={80} high={92} optimum={0} value={use} />
      )}
      <small>{detail}</small>
    </div>
  );
}

function Usage({ title, capacity }: { title: string; capacity: Capacity | null }) {
  return (
    <Meter
      title={title}
      use={capacity && capacity.total ? (100 * capacity.used) / capacity.total : null}
      detail={
        capacity
          ? capacity.total
            ? memoryText(capacity.used) +
              ' belegt · ' +
              memoryText(Math.max(0, capacity.total - capacity.used)) +
              ' frei'
            : 'Nicht eingerichtet'
          : 'Messwert fehlt'
      }
    />
  );
}

export function OperationsOverview() {
  const [data, setData] = useState<Operations | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    let pending = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      if (!active || pending || document.hidden) return;
      clearTimeout(timer);
      pending = true;
      try {
        const snapshot = await api<Operations>(
          '/operations',
          undefined,
          'GET',
          AbortSignal.timeout(6500),
        );
        if (active) {
          setData(snapshot);
          setError(false);
        }
      } catch {
        if (active) setError(true);
      } finally {
        pending = false;
        if (active && !document.hidden) timer = setTimeout(() => void refresh(), 5000);
      }
    }
    function visibility() {
      if (document.hidden) clearTimeout(timer);
      else void refresh();
    }
    void refresh();
    document.addEventListener('visibilitychange', visibility);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  const last = data?.server.latest;
  const stale = error || Boolean(last && Date.now() - last.at > 15_000);
  const models = data?.ocr.engines ?? [];
  const available = models.filter((model) => model.state === 'available').length;
  const offline = models.filter((model) => model.state === 'unavailable').length;
  const preferred = models.find((model) => model.state === 'available');
  const label = (id: string) => models.find((model) => model.id === id)?.label ?? id;
  const attempts = models.reduce((sum, model) => sum + model.attempts, 0);
  const successes = models.reduce((sum, model) => sum + model.success, 0);
  const avg = attempts
    ? Math.round(
        models.reduce((sum, model) => sum + (model.averageMs ?? 0) * model.attempts, 0) / attempts,
      )
    : null;
  const chart = data?.server.history ?? [];
  const busy = chart.length >= 12 && chart.slice(-12).every((point) => point.cpu >= 85);
  const lowDisk = Boolean(
    last?.disk && last.disk.total && last.disk.used / last.disk.total >= 0.92,
  );
  const lowRam = Boolean(last && last.ram.total && last.ram.used / last.ram.total >= 0.92);

  return (
    <div className="ops-overview">
      <section className="ops-panel" aria-labelledby="ops-server">
        <header className="ops-heading">
          <div>
            <h2 id="ops-server">Serverauslastung</h2>
            <small>{last ? 'Messung ' + date.format(last.at) : 'CPU, RAM und Speicherplatz'}</small>
          </div>
          <span
            className="ops-status"
            data-state={stale || busy || lowDisk || lowRam ? 'warning' : 'ok'}
          >
            {stale
              ? 'Messung unterbrochen'
              : busy
                ? 'CPU seit 1 Min. stark ausgelastet'
                : lowDisk || lowRam
                  ? 'Wenig freie Kapazität'
                  : last
                    ? 'Live · alle 5 Sek.'
                    : 'Wird geladen'}
          </span>
        </header>
        {last && (
          <>
            <div className="ops-meters">
              <Meter
                title="CPU"
                use={last.cpu}
                detail={last.cores + ' Kerne · Last (1 Min.) ' + number.format(last.load)}
              />
              <Usage title="Arbeitsspeicher" capacity={last.ram} />
              <Usage title="Server-Festplatte" capacity={last.disk} />
              <Usage title="Auslagerungsspeicher" capacity={last.swap} />
            </div>
            {chart.length > 1 && (
              <div className="ops-history">
                <div className="ops-history-caption">
                  <strong>CPU und RAM · letzte 5 Min.</strong>
                  <span>0–100 %</span>
                </div>
                <div className="ops-chart" aria-hidden="true">
                  {chart.map((point) => (
                    <div className="ops-chart-point" key={point.at}>
                      <i style={{ height: Math.max(0, Math.min(100, point.cpu)) + '%' }} />
                      <i style={{ height: Math.max(0, Math.min(100, point.ram)) + '%' }} />
                    </div>
                  ))}
                </div>
                <div className="ops-key">
                  <span>CPU</span>
                  <span>RAM</span>
                </div>
              </div>
            )}
          </>
        )}
      </section>
      <section className="ops-panel" aria-labelledby="ops-models">
        <header className="ops-heading">
          <div>
            <h2 id="ops-models">KI-Modellüberwachung</h2>
            <small>Lokale Belegerkennung · Deutsch und Englisch</small>
          </div>
          {data && (
            <span className="ops-status" data-state={stale || offline ? 'warning' : 'ok'}>
              {stale ? 'Stand veraltet' : offline ? 'Ausfall erkannt' : 'Automatische Umschaltung'}
            </span>
          )}
        </header>
        {!data ? (
          <p>{error ? 'Monitoring konnte nicht geladen werden.' : 'Modellstatus wird geladen …'}</p>
        ) : (
          <>
            <div className="ops-meters ops-kpis">
              <div>
                <span>Verfügbarkeit</span>
                <strong>
                  {available} / {models.length}
                </strong>
                <small>OCR-Laufzeiten geprüft und verfügbar</small>
              </div>
              <div>
                <span>Erfolgsquote</span>
                <strong>{attempts ? percent((100 * successes) / attempts) : '—'}</strong>
                <small>{attempts} produktive OCR-Versuche · 24 Std.</small>
              </div>
              <div>
                <span>Mittlere Antwortzeit</span>
                <strong>{avg === null ? '—' : duration(avg)}</strong>
                <small>Produktive Versuche · 24 Std.</small>
              </div>
              <div>
                <span>Bevorzugte Laufzeit</span>
                <strong className="ops-route">
                  {preferred?.label ??
                    (offline === models.length ? 'Keine verfügbar' : 'Wird geprüft')}
                </strong>
                <small>
                  {data.ocr.lastUsed
                    ? 'Zuletzt verwendet · ' + label(data.ocr.lastUsed.engine)
                    : 'Noch kein produktiver Scan'}
                </small>
              </div>
            </div>
            <div className="ops-models">
              {models.map((model, index) => (
                <div className="ops-model" key={model.id}>
                  <div>
                    <strong>{model.label}</strong>
                    <small>{index === 0 ? 'Primär' : 'Ersatz'}</small>
                  </div>
                  <span
                    className="ops-status"
                    data-state={
                      model.state === 'unavailable'
                        ? 'warning'
                        : model.state === 'available'
                          ? 'ok'
                          : 'pending'
                    }
                  >
                    {statusLabels[model.state]}
                  </span>
                  <div>
                    <small>Letzter Erfolg</small>
                    <span>{model.lastSuccess ? date.format(model.lastSuccess) : '—'}</span>
                  </div>
                  <div>
                    <small>{model.reason ? reasons[model.reason] : 'Letzte Prüfung'}</small>
                    <span>
                      {model.checkedAt ? date.format(model.checkedAt) : '—'}
                      {model.latencyMs !== null ? ' · ' + duration(model.latencyMs) : ''}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <details className="ops-events">
              <summary>
                Betriebsereignisse <span>{data.ocr.incidents.length}</span>
              </summary>
              {data.ocr.incidents.length ? (
                <ul>
                  {data.ocr.incidents.map((incident, i) => (
                    <li key={incident.at + ':' + incident.engine + ':' + incident.event + ':' + i}>
                      <strong>{eventLabels[incident.event]}</strong>
                      <span>
                        {label(incident.engine)}
                        {incident.reason ? ' · ' + reasons[incident.reason] : ''}
                      </span>
                      <time dateTime={new Date(incident.at).toISOString()}>
                        {date.format(incident.at)}
                      </time>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Seit API-Start sind keine Ausfälle aufgezeichnet.</p>
              )}
            </details>
          </>
        )}
      </section>
    </div>
  );
}
