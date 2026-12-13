import { PublicPricing } from './billing/PublicPricing';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LegalPage } from './LegalPages';
import { Landing } from './Landing';
import { CompanyLogin } from './CompanyLogin';
import { CompanyApp } from './CompanyApp';
import { ConfirmRegistration } from './ConfirmRegistration';
import { Registration } from './Registration';
import './styles.css';
import '../../../packages/design-tokens/buttons.css';
const root = document.getElementById('root');
if (!root) throw new Error('Der Anwendungseinstieg fehlt.');
const path = window.location.pathname.replace(/\/$/, '') || '/';
const Screen = ['/impressum', '/datenschutz', '/agb', '/auftragsverarbeitung'].includes(path)
  ? () => <LegalPage path={path} />
  : path === '/preise'
    ? PublicPricing
    : path === '/bestaetigen'
      ? ConfirmRegistration
      : path === '/registrieren'
        ? Registration
        : path === '/anmelden'
          ? CompanyLogin
          : path === '/app' || path.startsWith('/app/')
            ? CompanyApp
            : Landing;
createRoot(root).render(
  <StrictMode>
    <Screen />
  </StrictMode>,
);
