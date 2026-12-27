import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const isCapacitorNative = typeof window !== 'undefined' && 'Capacitor' in window;

if (import.meta.env.PROD && !isCapacitorNative && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => {
      // Falha silenciosa caso o ambiente restrinja service worker
    });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
