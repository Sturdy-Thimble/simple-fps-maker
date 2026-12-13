/**
 * SV (owner, 2026-12-12): Save game and Load game: the slot lists of the pause menu (and the title screen's Load game).
 * Six manual slots and the quicksave slot, each empty, a save (map, mission, mode, difficulty, date and time, play
 * time, health), or a save that cannot be loaded and says why (damaged, from a newer version, from another game, for a
 * map the game no longer has). Saving over a save asks first; so does deleting one. Saves can be exported to a file
 * and imported again. Storage is src/player/saveSlots.ts, the format src/runtime/saveFormat.ts.
 */
import { Download, FolderOpen, Save, Trash2, Undo2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { APP_VERSION } from '../project/package';
import type { SavingRule } from '../project/types';
import type { QuickSave } from '../runtime/game';
import { decodeSave, makeSave, MANUAL_SLOT_IDS, QUICK_SLOT, slotName, type GameSave, type SaveRun } from '../runtime/saveFormat';
import { ALL_SLOTS, saveFileName, type SaveStore, type SaveWhere, type SlotInfo, type WriteResult } from './saveSlots';

/** What the game shell gives a map being played so it can save and load (Session's `saves`). */
export interface SaveHost {
  store: SaveStore;
  game: { id: string; title: string };
  /** The creator's Saving rule: 'both', 'checkpoints' (no saving) or 'saves'. */
  rule: SavingRule;
  /** Where in the game the player is now (the shell's run). */
  run(): Omit<SaveRun, 'level'>;
  /** What the slot list shows for the map being played. */
  label(): { map: string; mission: string | null; mode: string; difficulty: string };
  /** Why this save cannot be loaded in this game as it is now (a map it no longer has), or null. */
  why(save: GameSave): string | null;
  /**
   * Load a save. 'here': it is for the map, difficulty and place being played: the shell took its journal and the like,
   * and the map being played restores the game. 'away': the shell is starting its map, which restores it. Or why not.
   */
  load(save: GameSave): 'here' | 'away' | string;
}

/** A save of the game as it is now, for `slot`. */
export function newSave(host: SaveHost, slot: string, state: QuickSave): GameSave {
  return makeSave({ game: host.game, app: APP_VERSION, slot, run: { ...host.run(), level: state.level }, label: host.label(), state });
}

const pad2 = (n: number) => String(n).padStart(2, '0');
/** "12 Dec 2026, 14:03". */
export function whenSaved(ms: number | undefined): string {
  if (!ms) return 'date unknown';
  const d = new Date(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}, ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
const playTime = (s: number) => `${Math.floor(s / 60)}:${pad2(Math.round(s) % 60)}`;

const PROBLEM_TITLE: Record<string, string> = {
  corrupt: 'Damaged',
  invalid: 'Cannot be loaded',
  newer: 'From a newer version',
  'other-game': 'From another game',
};

type Confirm = { kind: 'overwrite' | 'delete'; slot: string; what: string } | null;

export function SaveSlotsPanel({
  mode,
  host,
  cannotSave = null,
  onSave,
  onLoad,
  onClose,
  closeLabel = 'Back',
}: {
  mode: 'save' | 'load';
  host: Pick<SaveHost, 'store' | 'game' | 'why'>;
  /** Save mode: why the game cannot be saved just now (null: it can). */
  cannotSave?: string | null;
  /** Save mode: save the game into this slot. */
  onSave?: (slot: string) => Promise<WriteResult>;
  onLoad: (save: GameSave) => void;
  onClose: () => void;
  closeLabel?: string;
}) {
  const [slots, setSlots] = useState<SlotInfo[] | null>(null);
  const [where, setWhere] = useState<SaveWhere | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  const refresh = async () => {
    const list = await host.store.list();
    if (alive.current) setSlots(list);
  };
  useEffect(() => {
    void refresh();
    void host.store.where().then((w) => alive.current && setWhere(w));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host.store]);

  const shown = (slots ?? []).filter((s) => (mode === 'save' ? s.slot !== QUICK_SLOT : true));
  const describe = (s: SlotInfo) => {
    const l = s.label;
    return [l?.map || 'A map', l?.mission, l?.mode, l?.difficulty].filter(Boolean).join(' · ');
  };

  const doSave = async (slot: string) => {
    if (!onSave) return;
    setConfirm(null);
    setBusy(true);
    setStatus('Saving…');
    const r = await onSave(slot);
    if (!alive.current) return;
    setBusy(false);
    setStatus(r.ok ? `Saved in ${slotName(slot)}.` : r.message);
    await refresh();
  };
  const askSave = (s: SlotInfo) => {
    if (cannotSave) return setStatus(cannotSave);
    if (s.state === 'empty') return void doSave(s.slot);
    setConfirm({
      kind: 'overwrite',
      slot: s.slot,
      what: s.state === 'ok' ? `${describe(s)}, saved ${whenSaved(s.savedAt)}` : (PROBLEM_TITLE[s.state] ?? 'a save'),
    });
  };
  const doDelete = async (slot: string) => {
    setConfirm(null);
    setBusy(true);
    const r = await host.store.remove(slot);
    if (!alive.current) return;
    setBusy(false);
    setStatus(r.ok ? `${slotName(slot)} is empty now.` : r.message.replace(/^Not saved/, 'Not deleted'));
    await refresh();
  };
  const doExport = async (s: SlotInfo) => {
    const text = await host.store.exportText(s.slot);
    if (!text) return setStatus('That save cannot be exported.');
    try {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = saveFileName(host.game.title || 'Game', slotName(s.slot), s.savedAt ?? 0);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setStatus(`${slotName(s.slot)} exported to a file.`);
    } catch {
      setStatus('The file could not be made in this browser.');
    }
  };
  const doImport = async (f: File) => {
    let text: string;
    try {
      text = await f.text();
    } catch {
      return setStatus('That file could not be read.');
    }
    const c = decodeSave(text, host.game.id);
    if (!c.ok) return setStatus(`Not imported: ${c.message}`);
    const why = host.why(c.save);
    if (why) return setStatus(`Not imported: ${why}`);
    const list = slots ?? (await host.store.list());
    const free = MANUAL_SLOT_IDS.find((id) => list.find((s) => s.slot === id)?.state === 'empty');
    if (!free) return setStatus('Not imported: every slot holds a save. Delete one first, then import again.');
    setBusy(true);
    const r = await host.store.write(free, { ...c.save, slot: free });
    if (!alive.current) return;
    setBusy(false);
    setStatus(r.ok ? `Imported into ${slotName(free)}.` : r.message.replace(/^Not saved/, 'Not imported'));
    await refresh();
  };

  return (
    <div className="play-menu-wrap">
      <div className="play-menu play-saves" role="dialog" aria-label={mode === 'save' ? 'Save game' : 'Load game'} data-testid="play-saves" data-mode={mode}>
        <h2>{mode === 'save' ? 'Save game' : 'Load game'}</h2>
        {mode === 'save' && cannotSave && (
          <p className="play-option-note" data-testid="saves-cannot">
            {cannotSave}
          </p>
        )}
        {where === 'memory' && (
          <p className="play-option-note" data-testid="saves-memory">
            This browser keeps nothing for this page, so saves last only until it is closed. Export a save to a file to keep it.
          </p>
        )}
        {!slots ? (
          <p className="play-option-note">Reading the saves…</p>
        ) : (
          <ul className="save-slots" data-testid="save-slots">
            {shown.map((s) => {
              const why = s.state === 'ok' && s.save ? host.why(s.save) : null;
              return (
                <li key={s.slot} className={`save-slot ${s.state}`} data-testid={`save-slot-${s.slot}`} data-state={s.state}>
                  <div className="save-slot-head">
                    <strong>{slotName(s.slot)}</strong>
                    <span className="save-slot-when">{s.state === 'empty' ? 'Empty' : whenSaved(s.savedAt)}</span>
                  </div>
                  {s.state === 'ok' ? (
                    <div className="save-slot-info" data-testid={`save-slot-${s.slot}-info`}>
                      <span>{describe(s)}</span>
                      <small>
                        Played {playTime(s.label?.playTime ?? 0)} on this map · health {s.label?.health ?? '?'}
                        {s.label?.armor ? ` · armor ${s.label.armor}` : ''}
                        {s.label?.checkpoint ? ` · checkpoint ${s.label.checkpoint}` : ''}
                      </small>
                      {why && <small className="save-slot-problem">{why}</small>}
                    </div>
                  ) : s.state !== 'empty' ? (
                    <div className="save-slot-info" data-testid={`save-slot-${s.slot}-info`}>
                      <span className="save-slot-problem">
                        {PROBLEM_TITLE[s.state]}
                        {s.label?.map ? ` (${s.label.map})` : ''}
                      </span>
                      <small>{s.message}</small>
                    </div>
                  ) : null}
                  <div className="save-slot-actions">
                    {mode === 'save' && (
                      <button className="btn btn-small" data-testid={`save-slot-${s.slot}-save`} disabled={busy || !!cannotSave} onClick={() => askSave(s)}>
                        <Save size={13} /> {s.state === 'empty' ? 'Save here' : 'Save over it'}
                      </button>
                    )}
                    {mode === 'load' && s.state === 'ok' && s.save && (
                      <button
                        className="btn btn-small btn-primary"
                        data-testid={`save-slot-${s.slot}-load`}
                        disabled={busy || !!why}
                        onClick={() => onLoad(s.save!)}
                      >
                        <FolderOpen size={13} /> Load
                      </button>
                    )}
                    {s.state === 'ok' && (
                      <button className="btn btn-small" data-testid={`save-slot-${s.slot}-export`} disabled={busy} onClick={() => void doExport(s)}>
                        <Download size={13} /> Export
                      </button>
                    )}
                    {s.state !== 'empty' && (
                      <button
                        className="btn btn-small"
                        data-testid={`save-slot-${s.slot}-delete`}
                        disabled={busy}
                        onClick={() =>
                          setConfirm({ kind: 'delete', slot: s.slot, what: s.state === 'ok' ? describe(s) : (PROBLEM_TITLE[s.state] ?? 'a save') })
                        }
                      >
                        <Trash2 size={13} /> Delete
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {confirm && (
          <div className="save-confirm" role="alertdialog" aria-label="Are you sure?" data-testid="save-confirm">
            <p>
              {confirm.kind === 'overwrite'
                ? `Save over ${slotName(confirm.slot)} (${confirm.what})? That save will be gone.`
                : `Delete ${slotName(confirm.slot)} (${confirm.what})? It cannot be brought back.`}
            </p>
            <div className="play-menu-row">
              <button
                className="btn btn-primary"
                data-testid="save-confirm-yes"
                onClick={() => void (confirm.kind === 'overwrite' ? doSave(confirm.slot) : doDelete(confirm.slot))}
              >
                {confirm.kind === 'overwrite' ? 'Save over it' : 'Delete'}
              </button>
              <button className="btn" data-testid="save-confirm-no" onClick={() => setConfirm(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        <p className="play-option-note" data-testid="saves-status" aria-live="polite">
          {status}
        </p>
        <div className="play-menu-row">
          <button className="btn" data-testid="save-import" disabled={busy} onClick={() => file.current?.click()}>
            <Upload size={15} /> Import a save file
          </button>
          <button className="btn" data-testid="save-close" onClick={onClose}>
            <Undo2 size={15} /> {closeLabel}
          </button>
        </div>
        <input
          ref={file}
          type="file"
          accept=".sfmsave,.json,application/json"
          hidden
          data-testid="save-import-file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void doImport(f);
          }}
        />
      </div>
    </div>
  );
}

/** Any slot of this game holds a save (for the title screen's Load game). */
export async function anySaves(store: SaveStore): Promise<boolean> {
  const list = await store.list();
  return list.some((s) => s.state !== 'empty' && ALL_SLOTS.includes(s.slot));
}
