import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import '../../../packages/design-tokens/buttons.css';

const root = document.getElementById('root');
if (!root) throw new Error('Der Anwendungseinstieg fehlt.');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
