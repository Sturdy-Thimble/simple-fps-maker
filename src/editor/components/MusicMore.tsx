/**
 * MX (owner, 2026-12-12): more of the music window. The shape of a made tune (a second style blended in, how complex
 * its melody, harmony and rhythm are, how syncopated, how many sections, how driven), each automatic until it is set;
 * and the map's music from a file of your own (use one, or replace the file a sound uses).
 */
import { FileAudio, Upload } from 'lucide-react';
import { ALL_MUSIC_GENRES, type GenreId, type MusicRecipe } from '../../music';
import { AUDIO_TYPES } from '../../project/media';
import { store } from '../store';
import { Field, Segmented } from './controls';
import { PlainSelect } from './storyControls';

/** The 0 … 1 shaping settings, as the maker shows them. */
const SHAPES = [
  { key: 'melody', label: 'Melody', lo: 'Simple', hi: 'Complex', tip: 'Few long notes on the beat … busy runs, leaps and ornaments' },
  { key: 'harmony', label: 'Harmony', lo: 'Plain', hi: 'Rich', tip: 'Bare chords that change slowly … sevenths and ninths, a new chord every bar' },
  {
    key: 'rhythm',
    label: 'Rhythm',
    lo: 'Simple',
    hi: 'Busy',
    tip: 'The style’s plainest beat with few fills … its busiest, with ghost notes and a fill every phrase',
  },
  { key: 'syncopation', label: 'Syncopation', lo: 'On the beat', hi: 'Off the beat', tip: 'How often notes and kicks are pushed ahead of the beat' },
  {
    key: 'drive',
    label: 'Drive',
    lo: 'Clean',
    hi: 'Driven',
    tip: 'How hard the instruments are pushed into saturation: denser and grittier at the same loudness',
  },
] as const satisfies readonly { key: keyof MusicRecipe; label: string; lo: string; hi: string; tip: string }[];

const SECTIONS: { value: number; label: string; tip: string }[] = [
  { value: 0, label: 'Automatic', tip: 'The style chooses' },
  { value: 1, label: '1', tip: 'One section all through' },
  { value: 2, label: '2', tip: 'Two sections (A and B)' },
  { value: 3, label: '3', tip: 'Three sections' },
  { value: 4, label: '4', tip: 'Four sections' },
];

/** The maker's shaping controls: a blend, the sliders and the sections. Every one is automatic until it is set. */
export function ShapeControls({ extra, genre, onChange }: { extra: Partial<MusicRecipe>; genre: GenreId; onChange: (patch: Partial<MusicRecipe>) => void }) {
  const set = (k: (typeof SHAPES)[number]['key'], v: number | undefined) => onChange({ [k]: v } as Partial<MusicRecipe>);
  const blends = [{ id: 'none', name: 'None (just this style)' }, ...ALL_MUSIC_GENRES.filter((g) => g.id !== genre).map((g) => ({ id: g.id, name: g.name }))];
  const blend = extra.blend && extra.blend !== genre ? extra.blend : 'none';
  return (
    <details className="music-more" data-testid="music-shape">
      <summary data-testid="music-shape-open">More: blend, melody, harmony, rhythm, sections, drive</summary>
      <Field label="Blend with" hint="A second style mixed in: its drums, bass and the parts that make it that style, under this style’s tune and chords">
        <PlainSelect value={blend} options={blends} onChange={(v) => onChange({ blend: v === 'none' ? undefined : (v as GenreId) })} testId="music-blend" />
      </Field>
      {SHAPES.map((s) => {
        const v = extra[s.key];
        return (
          <Field key={s.key} label={s.label} hint={s.tip}>
            <span className="music-energy">
              <span className="music-end">{s.lo}</span>
              <input
                type="range"
                className="music-range"
                min={0}
                max={100}
                value={v === undefined ? 50 : Math.round(v * 100)}
                aria-label={s.label}
                data-testid={`music-${s.key}`}
                onChange={(e) => set(s.key, Number(e.target.value) / 100)}
              />
              <span className="music-end">{s.hi}</span>
              {v === undefined ? (
                <span className="music-end" data-testid={`music-${s.key}-state`}>
                  (automatic)
                </span>
              ) : (
                <button className="link-btn" data-testid={`music-${s.key}-auto`} onClick={() => set(s.key, undefined)}>
                  Back to automatic
                </button>
              )}
            </span>
          </Field>
        );
      })}
      <Field label="Sections" plain>
        <Segmented value={extra.sections ?? 0} testId="music-sections" options={SECTIONS} onChange={(n) => onChange({ sections: n === 0 ? undefined : n })} />
      </Field>
    </details>
  );
}

const ACCEPT =
  [...new Set(Object.values(AUDIO_TYPES))].join(',') +
  ',' +
  Object.keys(AUDIO_TYPES)
    .map((e) => `.${e}`)
    .join(',');

function chooseSound(then: (f: File) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = ACCEPT;
  input.onchange = () => {
    const f = input.files?.[0];
    if (f) then(f);
  };
  input.click();
}

/**
 * A sound file of your own as this map's music: it is checked and added to the project's sounds, then used. One undo
 * step. Returns the new sound's id, or null (the file was refused, with the reason said).
 */
export async function putOwnMusicFile(file: File): Promise<string | null> {
  const h = store.beginBatch(`Music: ${file.name}`);
  let id: string | null = null;
  try {
    id = await store.importSound(file, file.name);
    if (id && !store.setMusic(id)) id = null;
  } finally {
    store.endBatch(!!id, h);
  }
  return id;
}

/**
 * Replace the file one of the project's sounds plays with another (WAV, MP3, OGG…): every map, the title screen and the
 * game sounds that use it play the new file. The sound keeps its id; it takes the new file's name. One undo step (undo
 * puts the old file back). Returns false when the file was refused (the reason is said).
 */
export async function replaceMusicFile(id: string, file: File): Promise<boolean> {
  const old = store.getState().project?.assets.find((a) => a.id === id);
  if (!old || old.kind === 'music') return false;
  const h = store.beginBatch(`Replace the file of "${old.name}"`);
  let ok = false;
  try {
    const tmp = await store.importSound(file, file.name);
    const got = tmp ? store.getState().project?.assets.find((a) => a.id === tmp) : undefined;
    if (tmp && got?.file)
      ok = store.edit(`Replace the file of "${old.name}"`, (p) => ({
        ...p,
        assets: p.assets
          .filter((a) => a.id !== tmp)
          .map((a) => (a.id === id ? { ...a, name: got.name, mime: got.mime, size: got.size, duration: got.duration, file: got.file } : a)),
      }));
  } finally {
    store.endBatch(ok, h);
  }
  if (ok) store.log('success', `"${file.name}" now plays where "${old.name}" did.`, true);
  return ok;
}

/** The buttons for a file of your own, in the music window's strip (for the open map). */
export function OwnFileButtons({ soundId, onNote }: { soundId: string | null; onNote: (note: string) => void }) {
  return (
    <span className="music-own-file" style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '2px 14px', whiteSpace: 'nowrap' }}>
      <button
        className="link-btn"
        data-testid="music-own-file"
        data-tip="Use a WAV, MP3 or OGG file of your own as this map's music"
        onClick={() =>
          chooseSound(async (f) => {
            if (await putOwnMusicFile(f)) onNote(`"${f.name}" now plays on this map.`);
          })
        }
      >
        <Upload size={13} /> Your own file…
      </button>
      {soundId && (
        <button
          className="link-btn"
          data-testid="music-replace-file"
          data-tip="Play another file in its place, wherever this sound is used"
          onClick={() =>
            chooseSound(async (f) => {
              if (await replaceMusicFile(soundId, f)) onNote(`The file is replaced: "${f.name}" plays wherever the old one did.`);
            })
          }
        >
          <FileAudio size={13} /> Replace the file…
        </button>
      )}
    </span>
  );
}
