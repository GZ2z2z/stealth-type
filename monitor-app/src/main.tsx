import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { readCachedResolvedTheme } from './utils/dashboard';
import './styles/theme.css';
import './styles/practice.css';
import './styles/studio.css';
import './styles/collection.css';
import './styles/frames.css';
import './styles/prompts.css';
import './styles/keyboard-styles.css';
import './styles/v12.css';
import './styles/ambient.css';

// Synchronously apply cached or OS theme before initial React mount to prevent FOUC (CSP-safe)
const initialTheme =
  readCachedResolvedTheme() ??
  (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
document.documentElement.setAttribute('data-theme', initialTheme);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary title="StealthType 界面异常">
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
