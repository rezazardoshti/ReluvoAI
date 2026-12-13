import { LegalLinks } from '../LegalPages';
import { useEffect, useState } from 'react';
import { companyApi, CompanyApiError, type CompanyIdentity } from '../company-api';
import logo from '../../../../assets/branding/ReluvoAI.jpeg';
import { PricingCards, AppSelection, Breakdown } from './Pricing';
import { type AddonId, type PriceCatalog } from '../../../../packages/api-client/billing';
export function PublicPricing() {
  const [catalog, setCatalog] = useState<PriceCatalog | null>(null),
    [selected, setSelected] = useState<AddonId[]>(['zeiten', 'arbeitsplan', 'abwesenheiten']),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const identity = await companyApi<CompanyIdentity>('/auth/me');
        if (identity.companies.length) {
          if (active) window.location.replace('/app/pakete' + window.location.search);
          return;
        }
      } catch (e) {
        if (!(e instanceof CompanyApiError && e.status === 401)) throw e;
      }
      return fetch('/v1/billing/catalog', { cache: 'no-store' });
    }
    void load()
      .then(async (r) => {
        if (!r) return;
        if (!r.ok) throw Error('Die Preise konnten nicht geladen werden.');
        return r.json() as Promise<PriceCatalog>;
      })
      .then((c) => {
        if (active && c) setCatalog(c);
      })
      .catch((e) => {
        if (active) setError((e as Error).message);
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <div className="company-public">
      <header className="company-public-header">
        <a href="/">
          <img src={logo} alt="ReluvoAI" />
        </a>
        <nav>
          <a href="/anmelden">Anmelden</a>
          <a className="company-public-primary" href="/registrieren">
            Firma registrieren
          </a>
        </nav>
      </header>
      <main className="billing-page" style={{ padding: '40px 24px 70px' }}>
        <div className="page-heading">
          <div>
            <p className="eyebrow">Einfach passend</p>
            <h1>Ihre Apps. Ihr Paket.</h1>
            <p className="subtitle">
              Alle Preise monatlich netto. Eine gegebenenfalls anfallende Umsatzsteuer wird vor der
              Zahlung angezeigt.
            </p>
          </div>
        </div>
        {error && <p role="alert">{error}</p>}
        {catalog ? (
          <>
            <PricingCards
              catalog={catalog}
              count={catalog.includedEmployees}
              selection={selected}
              onSelect={setSelected}
            />
            <div className="billing-grid">
              <section className="panel panel-body">
                <h2>Oder individuell zusammenstellen</h2>
                <AppSelection catalog={catalog} selected={selected} onChange={setSelected} />
              </section>
              <section className="panel panel-body">
                <h2>Ihr Preisbeispiel</h2>
                <Breakdown
                  catalog={catalog}
                  count={catalog.includedEmployees}
                  selected={selected}
                />
                <a className="primary" href="/registrieren">
                  Firma registrieren
                </a>
                <p className="billing-fine">
                  Nach der Registrierung wählen und bestätigen Sie Ihr Abo. Die Registrierung allein
                  löst keine Zahlung aus.
                </p>
              </section>
            </div>
            <p className="billing-hint">
              {catalog.includedEmployees} aktive Mitarbeiter sind in der Basis enthalten.
              Personenbezogene Zusatz-Apps zählen das ganze aktive Team. Archivierte Mitarbeiter und
              Adminzugänge ohne Mitarbeiterprofil zählen nicht.
            </p>
          </>
        ) : (
          !error && <p role="status">Preise werden geladen …</p>
        )}
      </main>
      <footer className="company-public-footer">
        <LegalLinks />
      </footer>
    </div>
  );
}
