import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { LocaleProvider } from './i18n/locale';
import { RouterProvider } from './router';
import './styles.css';

const root = document.getElementById('root');
if (root === null) {
  throw new Error('missing #root');
}
createRoot(root).render(
  <StrictMode>
    <LocaleProvider>
      <RouterProvider>
        <App />
      </RouterProvider>
    </LocaleProvider>
  </StrictMode>,
);
