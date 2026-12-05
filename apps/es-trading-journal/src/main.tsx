import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { resolveLanguage } from '@domain/settings/preferences';
import { App } from './app/App';
import i18n from './i18n';
import { applyLanguageToDocument, systemLanguages } from './services/theme-service';
import './styles/index.css';

const bootstrappedLanguage = document.documentElement.dataset.language;
const initialLanguage =
  bootstrappedLanguage === 'fa' || bootstrappedLanguage === 'en'
    ? bootstrappedLanguage
    : resolveLanguage('system', systemLanguages());
applyLanguageToDocument(initialLanguage);
void i18n.changeLanguage(initialLanguage);

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element was not found.');

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
