import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { initMonitoring } from './lib/monitoring';
// Typefaces, self-hosted (no third-party font request): one for reading, one for the sign lettering
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/hanken-grotesk/400.css';
import '@fontsource/hanken-grotesk/500.css';
import '@fontsource/hanken-grotesk/600.css';
import './index.css';

// Error monitoring (only when VITE_SENTRY_DSN is set; see src/lib/monitoring.ts)
initMonitoring();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
