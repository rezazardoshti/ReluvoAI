import { useInterfaceText } from './InterfaceLanguage';
import { InterfaceLabel } from './InterfaceLanguage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { companyApi } from './company-api';
import {
  notificationCategories,
  notificationWebUrl,
  type NotificationList,
  type NotificationPreferences as Preferences,
  type NotificationTarget,
} from '../../../packages/api-client/notifications';
import './notifications.css';

export function NotificationPreferences({ companyId }: { companyId: string }) {
  const base = '/companies/' + companyId + '/notifications/preferences';
  const [value, setValue] = useState<Preferences | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    companyApi<Preferences>(base)
      .then((v) => {
        if (active) setValue(v);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [base]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(t);
  }, [notice]);
  return (
    <section className="panel panel-body notification-preferences">
      <div>
        <h2>Mitteilungen</h2>
        <p>Wählen Sie, worüber die Glocke Sie informieren soll.</p>
      </div>
      {error && (
        <p role="alert" className="notification-error">
          {error}
        </p>
      )}
      {!value && !error && <p role="status">Einstellungen werden geladen …</p>}
      {value && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            setError('');
            setNotice('');
            companyApi<Preferences>(base, value, 'PATCH')
              .then((v) => {
                setValue(v);
                setNotice('Mitteilungen gespeichert.');
              })
              .catch((e) => setError(e.message))
              .finally(() => setBusy(false));
          }}
        >
          {Object.entries(notificationCategories).map(([key, label]) => (
            <label className="notification-setting" key={key}>
              <span>{label}</span>
              <input
                type="checkbox"
                role="switch"
                checked={value[(key + '_enabled') as keyof Preferences] === true}
                disabled={busy}
                onChange={(e) => setValue({ ...value, [key + '_enabled']: e.target.checked })}
              />
            </label>
          ))}
          {notice && (
            <p role="status" className="notification-success">
              {notice}
            </p>
          )}
          <button className="button primary" disabled={busy}>
            {busy ? 'Wird gespeichert …' : 'Einstellungen speichern'}
          </button>
        </form>
      )}
    </section>
  );
}

export function NotificationsBell({ companyId }: { companyId: string }) {
  const { localize, language: interfaceLocale } = useInterfaceText();

  const base = '/companies/' + companyId + '/notifications';
  const [data, setData] = useState<NotificationList | null>(null),
    [error, setError] = useState(''),
    [open, setOpen] = useState(false),
    [settings, setSettings] = useState(false),
    [unread, setUnread] = useState(false),
    [page, setPage] = useState(1),
    [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const load = useCallback(async () => {
    const d = await companyApi<NotificationList>(
      base + '?' + new URLSearchParams({ page: String(page), unread: String(unread) }),
    );
    setData(d);
    setError('');
  }, [base, page, unread]);
  useEffect(() => {
    let active = true;
    const read = async () => {
      try {
        const d = await companyApi<NotificationList>(
          base + '?' + new URLSearchParams({ page: String(page), unread: String(unread) }),
        );
        if (active) {
          setData(d);
          setError('');
        }
      } catch (e) {
        if (active) setError((e as Error).message);
      }
    };
    void read();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void read();
    }, 5000);
    window.addEventListener('focus', read);
    return () => {
      active = false;
      clearInterval(t);
      window.removeEventListener('focus', read);
    };
  }, [base, page, unread]);
  useEffect(() => {
    if (!open) return;
    const el = dialog.current;
    const prior = document.body.style.overflow;
    el?.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      el?.close();
      document.body.style.overflow = prior;
    };
  }, [open]);
  async function perform(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="notification-bell"
        type="button"
        aria-label={
          error
            ? 'Mitteilungen: Verbindung prüfen'
            : (data?.unread ?? 0) + ' ungelesene Mitteilungen'
        }
        aria-haspopup="dialog"
        onClick={() => {
          setSettings(false);
          setOpen(true);
          void perform(load);
        }}
      >
        <svg
          width="23"
          height="23"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z" />
          <path d="M10 21h4" />
        </svg>
        {!!data?.unread && (
          <span className="notification-count">{data.unread > 99 ? '99+' : data.unread}</span>
        )}
        {error && (
          <span className="notification-connection" aria-hidden="true">
            !
          </span>
        )}
      </button>
      {open && (
        <dialog
          ref={dialog}
          className="notification-dialog"
          aria-labelledby="notification-title"
          onCancel={(e) => {
            e.preventDefault();
            if (!busy) setOpen(false);
          }}
        >
          <header>
            <div>
              <h2 id="notification-title">Mitteilungen</h2>
              <p>{data ? data.unread + ' ungelesen' : 'Wird geladen …'}</p>
            </div>
            <button className="button" disabled={busy} onClick={() => setOpen(false)}>
              <InterfaceLabel label={localize('Schließen')} />
            </button>
          </header>
          <div className="notification-content">
            <div className="notification-tools">
              <button
                className="button"
                aria-pressed={!settings}
                onClick={() => setSettings(false)}
              >
                Mitteilungen
              </button>
              <button className="button" aria-pressed={settings} onClick={() => setSettings(true)}>
                <InterfaceLabel label={localize('Einstellungen')} />
              </button>
            </div>
            {settings ? (
              <NotificationPreferences companyId={companyId} />
            ) : (
              <>
                <div className="notification-tools">
                  <button
                    className="button"
                    aria-pressed={unread}
                    onClick={() => {
                      setUnread((v) => !v);
                      setPage(1);
                    }}
                  >
                    {unread ? 'Nur ungelesene' : 'Alle Mitteilungen'}
                  </button>
                  <button
                    className="button"
                    disabled={busy || !data?.unread}
                    onClick={() =>
                      void perform(() =>
                        companyApi(base + '/read-all', { before: data!.now }, 'PATCH'),
                      )
                    }
                  >
                    Alle als gelesen
                  </button>
                </div>
                {error && (
                  <div role="alert" className="notification-error">
                    {error}
                    <a className="button" href="/anmelden">
                      Erneut anmelden
                    </a>
                  </div>
                )}
                {!data && !error && <p role="status">Mitteilungen werden geladen …</p>}
                {data && !data.items.length && (
                  <div className="notification-empty">
                    <strong>Alles auf dem aktuellen Stand</strong>
                    <p>Hier erscheinen neue Mitteilungen zu Ihren Arbeitsbereichen.</p>
                  </div>
                )}
                <ul className="notification-list">
                  {data?.items.map((item) => (
                    <li key={item.id} className={item.read_at ? '' : 'notification-unread'}>
                      <button
                        className="notification-entry"
                        disabled={busy}
                        onClick={() =>
                          void perform(async () => {
                            const target = await companyApi<NotificationTarget>(
                              base + '/' + item.id + '/open',
                              {},
                            );
                            window.location.assign(notificationWebUrl(target, companyId));
                          })
                        }
                      >
                        <span className="notification-dot" aria-hidden="true" />
                        <span>
                          <small>{notificationCategories[item.category]}</small>
                          <strong>{item.title}</strong>
                          <span>{item.body}</span>
                          <time dateTime={item.created_at}>
                            {new Date(item.created_at).toLocaleString(interfaceLocale, {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })}
                          </time>
                        </span>
                      </button>
                      <div className="notification-row-tools">
                        {!item.read_at && (
                          <button
                            disabled={busy}
                            onClick={() =>
                              void perform(() =>
                                companyApi(base + '/' + item.id + '/read', {}, 'PATCH'),
                              )
                            }
                          >
                            Als gelesen
                          </button>
                        )}
                        <button
                          disabled={busy}
                          onClick={() =>
                            void perform(() =>
                              companyApi(base + '/' + item.id + '/hide', {}, 'PATCH'),
                            )
                          }
                        >
                          Entfernen
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
                {data && (page > 1 || data.hasNext) && (
                  <div className="notification-tools">
                    <button
                      className="button"
                      disabled={page === 1 || busy}
                      onClick={() => setPage((v) => v - 1)}
                    >
                      <InterfaceLabel label={localize('Zurück')} />
                    </button>
                    <span>Seite {page}</span>
                    <button
                      className="button"
                      disabled={!data.hasNext || busy}
                      onClick={() => setPage((v) => v + 1)}
                    >
                      <InterfaceLabel label={localize('Weiter')} />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </dialog>
      )}
    </>
  );
}
