import './fonts';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import * as store from './store';
import { loadStoryboard, loadStoryboardPreviews } from './storyboard';

createRoot(document.getElementById('root')!).render(<App />);
// the storyboard's photo list has to be known before the zine tidies up photos it doesn't use
loadStoryboard().then(() => {
  store.hydrate();
  loadStoryboardPreviews();
});

// handy for poking at state from the dev tools console
if (import.meta.env.DEV) Object.assign(window, { __zine: store });
