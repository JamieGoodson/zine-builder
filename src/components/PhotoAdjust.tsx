// Photo colour sliders + the colour test download. One setting for every photo, shared by
// the zine and the storyboard.
import { Fragment, useMemo, useState } from 'react';
import { downloadFile, exportColourTest } from '../export';
import { previewUrl } from '../images';
import type { PhotoMeta, Settings } from '../model';
import { ADJUST_RANGE, adjustOf, isNeutral, signed, type PhotoAdjust } from '../photoAdjust';
import { setSettings, toast, useStore } from '../store';
import { Icon } from './ui';

const SLIDERS: { key: keyof PhotoAdjust; setting: keyof Settings; label: string }[] = [
  { key: 'brightness', setting: 'photoBrightness', label: 'Brightness' },
  { key: 'contrast', setting: 'photoContrast', label: 'Contrast' },
  { key: 'saturation', setting: 'photoSaturation', label: 'Saturation' },
  { key: 'sharpness', setting: 'photoSharpness', label: 'Sharpness' },
];

/** The current adjustment, as an object that only changes when a slider does. */
export function usePhotoAdjust(): PhotoAdjust {
  const b = useStore((s) => s.settings.photoBrightness);
  const c = useStore((s) => s.settings.photoContrast);
  const sat = useStore((s) => s.settings.photoSaturation);
  const sharp = useStore((s) => s.settings.photoSharpness);
  return useMemo(
    () => adjustOf({ photoBrightness: b, photoContrast: c, photoSaturation: sat, photoSharpness: sharp }),
    [b, c, sat, sharp],
  );
}

export interface PhotoChoices {
  title: string;
  photos: PhotoMeta[];
}

interface Props {
  testPhoto: PhotoMeta | null; // the photo the colour test prints
  testNote?: string; // how to pick a different one
  note?: string;
  /** Give these (and onPickTest) to let people choose the test photo from thumbnails. */
  testChoices?: PhotoChoices[];
  onPickTest?: (id: string) => void;
}

function TestPhotoPicker({ current, choices, onPick }: { current: PhotoMeta | null; choices: PhotoChoices[]; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  useStore((s) => s.imgEpoch); // thumbnails appear as their previews load
  const groups = choices.filter((c) => c.photos.length);
  const thumb = (p: PhotoMeta) => {
    const url = previewUrl(p.id);
    return url ? <img src={url} alt="" draggable={false} /> : <span className="thumb-loading" />;
  };
  return (
    <div className="test-pick">
      <button
        className="test-pick-current"
        onClick={() => setOpen(!open)}
        disabled={!groups.length}
        aria-expanded={open}
        title="Choose the photo the colour test prints"
      >
        {current ? thumb(current) : <span className="thumb-loading" />}
        <span>
          <small>Test photo</small>
          <b>{current?.name ?? 'No photos yet'}</b>
        </span>
        {groups.length > 0 && <em>{open ? 'Done' : 'Change'}</em>}
      </button>
      {open && (
        <div className="test-pick-grid">
          {groups.map((g) => (
            <Fragment key={g.title}>
              <div className="test-pick-group">{g.title}</div>
              <div className="test-pick-thumbs">
                {g.photos.map((p) => (
                  <button
                    key={p.id}
                    className={'test-pick-thumb' + (p.id === current?.id ? ' on' : '')}
                    title={p.name}
                    aria-label={p.name}
                    onClick={() => {
                      onPick(p.id);
                      setOpen(false);
                    }}
                  >
                    {thumb(p)}
                  </button>
                ))}
              </div>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

export function PhotoAdjustControls({ testPhoto, testNote, note, testChoices, onPickTest }: Props) {
  const a = usePhotoAdjust();
  const dpi = useStore((s) => s.settings.dpi);
  const [making, setMaking] = useState(false);

  async function test() {
    if (!testPhoto) return;
    setMaking(true);
    try {
      downloadFile(await exportColourTest(testPhoto, a, dpi));
      toast('Saved photo-colour-test.pdf. Print it at 100% / Actual size.');
    } catch (e) {
      console.error(e);
      toast('Colour test failed: ' + (e as Error).message);
    } finally {
      setMaking(false);
    }
  }

  return (
    <div className="adjust">
      {SLIDERS.map(({ key, setting, label }) => (
        <label key={key} className="adjust-row" title="Double-click to reset">
          <span>{label}</span>
          <input
            type="range"
            min={ADJUST_RANGE[key].min}
            max={ADJUST_RANGE[key].max}
            step={1}
            value={a[key]}
            onChange={(e) => setSettings({ [setting]: +e.target.value })}
            onDoubleClick={() => setSettings({ [setting]: 0 })}
          />
          <output>{key === 'sharpness' ? a[key] : signed(a[key])}</output>
        </label>
      ))}
      <p className="hint">
        Changes your photos in the PDF only, not text, page colours or the white of the paper. Brightness lifts the midtones
        without blowing out highlights. Sharpness crispens fine detail that ink spreading softens; it’s sized for paper, so you’ll
        barely see it on screen. Photos will look too bright and colourful on screen: that’s expected.
        {note && ` ${note}`}
      </p>
      {testChoices && onPickTest && <TestPhotoPicker current={testPhoto} choices={testChoices} onPick={onPickTest} />}
      <div className="btn-row">
        <button className="btn small" onClick={test} disabled={!testPhoto || making}>
          <Icon name="file" size={14} /> {making ? 'Making colour test…' : 'Download colour test'}
        </button>
        <button
          className="btn small adjust-reset"
          onClick={() => setSettings({ photoBrightness: 0, photoContrast: 0, photoSaturation: 0, photoSharpness: 0 })}
          disabled={isNeutral(a)}
        >
          Reset
        </button>
      </div>
      <p className="hint">
        {testPhoto ? (
          <>
            Prints <b>{testPhoto.name}</b> nine ways around these settings on one A4 sheet. Print it on the paper you’ll use,
            pick the square you like best and set the sliders to its numbers.{testNote && ` ${testNote}`}
          </>
        ) : (
          'Add a photo to make a colour test.'
        )}
      </p>
    </div>
  );
}
