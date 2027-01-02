import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { LocaleProvider } from './i18n/locale';
import { RouterProvider } from './router';
import { StoreProvider } from './store';
import { DEMO } from './demo/flag';
import { startDemo } from './demo/server';
import './styles.css';

if (DEMO) {
  startDemo(import.meta.env.BASE_URL);
}

const root = document.getElementById('root');
if (root === null) {
  throw new Error('missing #root');
}
createRoot(root).render(
  <StrictMode>
    <LocaleProvider>
      <RouterProvider>
        <StoreProvider>
          <App />
        </StoreProvider>
      </RouterProvider>
    </LocaleProvider>
  </StrictMode>,
);
