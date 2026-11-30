import { useEffect, useRef, useState } from 'react';
import { canSaveInPlace } from '../project';
import { addText, newProject, openProjectFile, redo, saveProject, setExportOpen, setMode, setSettings, undo, useSlots, useStore } from '../store';
import * as storyboard from '../storyboard';
import { sheetCount } from '../storyboardLayout';
import { Icon } from './ui';

const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

function FileMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const dirty = useStore((s) => s.dirty);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);

  const item = (label: string, keys: string, run: () => void) => (
    <button
      className="menu-item"
      onClick={() => {
        setOpen(false);
        run();
      }}
    >
      <span>{label}</span>
      <kbd>{keys}</kbd>
    </button>
  );

  return (
    <div className="menu" ref={root}>
      <button className={'btn' + (open ? ' toggled' : '')} onClick={() => setOpen(!open)}>
        <Icon name="file" size={14} /> File <span className="caret">▾</span>
      </button>
      {open && (
        <div className="menu-list">
          {item('New project', '', () => {
            if (dirty && !confirm('Start a new project? This clears your zine and storyboard, and changes you haven’t saved to a file will be lost.')) return;
            newProject();
          })}
          {item('Open…', `${mod}O`, () => openProjectFile())}
          <div className="menu-sep" />
          {item('Save', `${mod}S`, () => saveProject())}
          {item('Save as…', `⇧${mod}S`, () => saveProject(true))}
          <p className="menu-note">
            Saves your zine and storyboard in one <b>.zine</b> file with all your photos inside, so you can move it or come back to it any time.
            {!canSaveInPlace && ' In this browser each save downloads a new copy.'}
          </p>
        </div>
      )}
    </div>
  );
}

function ModeSwitch() {
  const mode = useStore((s) => s.mode);
  return (
    <div className="seg mode-switch" role="tablist">
      <button
        role="tab"
        aria-selected={mode === 'storyboard'}
        className={mode === 'storyboard' ? 'on' : ''}
        onClick={() => setMode('storyboard')}
        title="Print your photos as cards to cut out and arrange"
      >
        <Icon name="cards" size={14} /> Storyboard
      </button>
      <button role="tab" aria-selected={mode === 'zine'} className={mode === 'zine' ? 'on' : ''} onClick={() => setMode('zine')}>
        <Icon name="book" size={14} /> Zine
      </button>
    </div>
  );
}

function ProjectName() {
  const name = useStore((s) => s.projectName);
  const dirty = useStore((s) => s.dirty);
  return (
    <div className="project-name" title={dirty ? `Unsaved changes — ${mod}S to save to a file` : 'Saved'}>
      <span className="ellipsis">{name}</span>
      {dirty && <span className="dirty-dot" aria-label="unsaved changes" />}
    </div>
  );
}

/** File menu + Save, shared by both modes: a project file holds the zine and the storyboard. */
function FileActions() {
  return (
    <>
      <FileMenu />
      <button className="btn" onClick={() => saveProject()} title={`Save zine + storyboard to a project file (${mod}S)`}>
        <Icon name="save" size={14} /> Save
      </button>
    </>
  );
}

function Brand() {
  return (
    <div className="brand">
      <span className="logo">
        <i />
        <i />
      </span>
      Zine Builder
    </div>
  );
}

function StoryboardBar() {
  const count = storyboard.useStoryboard((s) => s.photos.length);
  const per = storyboard.useStoryboard((s) => s.options.perSheet);
  const canUndo = storyboard.useStoryboard((s) => s.past.length > 0);
  const canRedo = storyboard.useStoryboard((s) => s.future.length > 0);
  const sheets = sheetCount(count, per);
  return (
    <header className="topbar">
      <Brand />
      <ModeSwitch />
      <ProjectName />
      <div className="meta">
        {count} photo{count === 1 ? '' : 's'} · {sheets} A4 sheet{sheets === 1 ? '' : 's'}
      </div>
      <div className="actions">
        <button className="icon-btn" onClick={storyboard.undo} disabled={!canUndo} title={`Undo (${mod}Z)`}>
          <Icon name="undo" />
        </button>
        <button className="icon-btn" onClick={storyboard.redo} disabled={!canRedo} title={`Redo (⇧${mod}Z)`}>
          <Icon name="redo" />
        </button>
        <span className="sep" />
        <FileActions />
        <button className="btn primary" onClick={storyboard.downloadStoryboard} disabled={!count}>
          <Icon name="download" size={15} /> Download PDF
        </button>
      </div>
    </header>
  );
}

export function TopBar() {
  const mode = useStore((s) => s.mode);
  return mode === 'storyboard' ? <StoryboardBar /> : <ZineBar />;
}

function ZineBar() {
  const slots = useSlots();
  const pages = useStore((s) => s.doc.pages.length);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const showGuides = useStore((s) => s.settings.showGuides);
  const activeSlot = useStore((s) => s.activeSlot);
  const sheets = slots.length / 4;
  const blanks = slots.length - pages;

  return (
    <header className="topbar">
      <Brand />
      <ModeSwitch />
      <ProjectName />
      <div className="meta">
        {pages} page{pages === 1 ? '' : 's'} · {sheets} A4 sheet{sheets === 1 ? '' : 's'}
        {blanks > 0 && <span className="pill">+{blanks} blank</span>}
      </div>
      <div className="actions">
        <button className="icon-btn" onClick={undo} disabled={!canUndo} title={`Undo (${mod}Z)`}>
          <Icon name="undo" />
        </button>
        <button className="icon-btn" onClick={redo} disabled={!canRedo} title={`Redo (⇧${mod}Z)`}>
          <Icon name="redo" />
        </button>
        <span className="sep" />
        <button className="btn" onClick={() => addText(activeSlot)} title="Add text to the current page">
          <Icon name="text" size={14} /> Text
        </button>
        <button className={'btn' + (showGuides ? ' toggled' : '')} onClick={() => setSettings({ showGuides: !showGuides })} title="Show printer margin + border guides">
          <Icon name="grid" size={14} /> Guides
        </button>
        <span className="sep" />
        <FileActions />
        <button className="btn primary" onClick={() => setExportOpen(true)}>
          <Icon name="printer" size={15} /> Print / PDF
        </button>
      </div>
    </header>
  );
}
