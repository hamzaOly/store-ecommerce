import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { StaffLocaleProvider } from './i18n/locale';
import { StaffApp } from './StaffApp';
import './staff.css';

const root = document.getElementById('root');
if (root === null) {
  throw new Error('missing #root');
}
createRoot(root).render(
  <StrictMode>
    <StaffLocaleProvider>
      <StaffApp />
    </StaffLocaleProvider>
  </StrictMode>,
);
