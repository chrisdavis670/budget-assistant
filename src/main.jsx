import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './phone.css';
import { applyTheme, themeChoice } from './components/ui.jsx';

// View mode before the first screen draws (no flash of the wrong colors), and follow the
// device when it switches between light and dark (e.g. iPhone at sunset)
applyTheme();
window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', () => {
  if (themeChoice() === 'system') { applyTheme(); window.dispatchEvent(new Event('ba-theme')); }
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
