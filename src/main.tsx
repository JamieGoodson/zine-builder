import './fonts';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import * as store from './store';

createRoot(document.getElementById('root')!).render(<App />);
store.hydrate();

// handy for poking at state from the dev tools console
if (import.meta.env.DEV) Object.assign(window, { __zine: store });
