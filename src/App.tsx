import { useEffect } from 'react';
import { ExportDialog } from './components/ExportDialog';
import { Inspector } from './components/Inspector';
import { Library } from './components/Library';
import { PageStrip } from './components/PageStrip';
import { goSpread, SpreadEditor } from './components/SpreadEditor';
import { StoryboardView } from './components/Storyboard';
import { TopBar } from './components/TopBar';
import * as storyboard from './storyboard';
import {
  deleteSelected,
  duplicateSelected,
  importPhotos,
  nudgeSelected,
  openProjectFile,
  redo,
  saveProject,
  select,
  toast,
  undo,
  useStore,
} from './store';

/** The storyboard only has undo/redo. Zine shortcuts would act on a zine you can't see. */
function storyboardKey(e: KeyboardEvent, mod: boolean, k: string) {
  if (mod && k === 's') {
    e.preventDefault();
    toast('The storyboard saves itself in this browser — no file needed.');
    return;
  }
  if (useStore.getState().busy) return;
  const t = e.target as HTMLElement;
  if (t.closest('input, textarea, select, [contenteditable]')) return;
  if (mod && (k === 'z' || k === 'y')) {
    e.preventDefault();
    if (k === 'y' || e.shiftKey) storyboard.redo();
    else storyboard.undo();
  }
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState();
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (st.mode === 'storyboard') return storyboardKey(e, mod, k);
      // file shortcuts work everywhere, even while typing
      if (mod && (k === 's' || k === 'o')) {
        e.preventDefault();
        if (st.busy) return;
        if (k === 's') saveProject(e.shiftKey);
        else openProjectFile();
        return;
      }
      if (st.exportOpen || st.busy) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && k === 'y') {
        e.preventDefault();
        redo();
      } else if (mod && k === 'd') {
        e.preventDefault();
        duplicateSelected();
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && st.sel) {
        e.preventDefault();
        deleteSelected();
      } else if (e.key === 'Escape') {
        select(null);
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        if (st.sel) {
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          nudgeSelected(dx, dy);
        } else if (e.key === 'ArrowLeft') goSpread(-1);
        else if (e.key === 'ArrowRight') goSpread(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function useWindowDrop() {
  useEffect(() => {
    // Files dropped anywhere else go into the library instead of the browser opening them.
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      const files = [...e.dataTransfer.files];
      if (useStore.getState().mode === 'storyboard') storyboard.importToStoryboard(files);
      else importPhotos(files);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);
}

export function App() {
  const loaded = useStore((s) => s.loaded);
  const exportOpen = useStore((s) => s.exportOpen);
  const toast = useStore((s) => s.toast);
  const busy = useStore((s) => s.busy);
  const mode = useStore((s) => s.mode);
  useShortcuts();
  useWindowDrop();

  if (!loaded) return <div className="loading">Loading your zine…</div>;

  return (
    <div className="app">
      <TopBar />
      {mode === 'storyboard' ? (
        <StoryboardView />
      ) : (
        <>
          <div className="main">
            <Library />
            <SpreadEditor />
            <Inspector />
          </div>
          <PageStrip />
        </>
      )}
      {mode === 'zine' && exportOpen && <ExportDialog />}
      {toast && <div className="toast">{toast}</div>}
      {busy && (
        <div className="busy">
          <div className="busy-card">
            {busy.label}
            {busy.total ? (
              <div className="bar">
                <div style={{ width: `${((busy.done ?? 0) / busy.total) * 100}%` }} />
              </div>
            ) : (
              <div className="bar indeterminate">
                <div />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
