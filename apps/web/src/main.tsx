import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div style={{ padding: 24 }}>
      <h1>StrongLifts Clone</h1>
      <p>Booting up...</p>
    </div>
  </StrictMode>,
);
