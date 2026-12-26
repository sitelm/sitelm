import React from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { applyTheme } from './lib/api';
import { App } from './App';

applyTheme(localStorage.getItem('sitelm_theme') || 'system');

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
