import { render } from 'preact';
import { App } from './app';
import { getLang, loadLang } from './i18n/t';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';

loadLang(getLang())
  .catch(() => {})
  .then(() => {
    const root = document.getElementById('app')!;
    root.textContent = '';
    render(<App />, root);
  });
import('./splash').then((m) => m.addSplashLinks());
