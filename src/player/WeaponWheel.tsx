/**
 * ARSENAL (owner 2026-12-12, master prompt Parts 3 and 9): the weapon wheel and the dual-wield choice on screen.
 *
 * The wheel shows while its button is held (the game keeps it: src/runtime/game.ts openWheel, weaponWheel.ts): each
 * weapon carried with its picture, name and ammunition, two of a weapon as their own entry, melee weapons and
 * explosives; the entry pointed at is lit and described in the middle; empty and locked entries are greyed. The mouse,
 * a stick or the finger holding the weapon button points; a finger can also touch an entry.
 *
 * The choice offered on picking up a second copy: dual-wield the two (the Dual-wield key, B; a touch on its button) or
 * keep them separate (a touch on that button, or simply carrying on).
 */
import { Lock, Swords } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { getSprite } from '../assets/builtin';
import { weaponThing } from '../project/things';
import type { WeaponId } from '../project/types';
import { entryDirection, type WheelEntry, type WheelView } from '../runtime/weaponWheel';
import './arsenal.css';

/** A weapon's pickup picture (null when the game has none for it). */
function pictureOf(w: WeaponId): string | null {
  const t = weaponThing(w);
  return (t && getSprite(t.sprite)?.url) || null;
}

const KIND_NAMES: Record<WheelEntry['kind'], string> = { gun: 'Gun', melee: 'Melee', explosive: 'Explosive', thrown: 'Thrown' };

function ammoText(e: WheelEntry): string {
  if (e.ammo === null) return e.kind === 'melee' ? 'Melee' : '—';
  return e.spare === null ? `${e.ammo}` : `${e.ammo} / ${e.spare}`;
}

/** A pickup picture drawn as big as fits: its see-through border trimmed off (sharp pixels), mirrored for a left hand. */
function Thumb({ url, size, flip = false, className }: { url: string; size: number; flip?: boolean; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    const img = new Image();
    img.onload = () => {
      const c = ref.current;
      const g = c?.getContext('2d');
      if (!live || !c || !g) return;
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      let box = [0, 0, w, h];
      try {
        // The picture's own pixels (see-through around them left out).
        const t = document.createElement('canvas');
        t.width = w;
        t.height = h;
        const tg = t.getContext('2d', { willReadFrequently: true })!;
        tg.drawImage(img, 0, 0);
        const d = tg.getImageData(0, 0, w, h).data;
        let x0 = w,
          y0 = h,
          x1 = -1,
          y1 = -1;
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++)
            if (d[(y * w + x) * 4 + 3] > 16) {
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
              if (y < y0) y0 = y;
              if (y > y1) y1 = y;
            }
        if (x1 >= x0 && y1 >= y0) box = [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
      } catch {
        /* the whole picture */
      }
      const k = Math.min(c.width / box[2], c.height / box[3]);
      g.clearRect(0, 0, c.width, c.height);
      g.imageSmoothingEnabled = false;
      g.save();
      if (flip) {
        g.translate(c.width, 0);
        g.scale(-1, 1);
      }
      g.drawImage(img, box[0], box[1], box[2], box[3], (c.width - box[2] * k) / 2, (c.height - box[3] * k) / 2, box[2] * k, box[3] * k);
      g.restore();
    };
    img.src = url;
    return () => {
      live = false;
    };
  }, [url, flip, size]);
  return <canvas ref={ref} width={size} height={Math.round(size * 0.6)} className={className} aria-hidden />;
}

function Icon({ e, size }: { e: WheelEntry; size: number }) {
  const url = pictureOf(e.weapon);
  if (!url) return <span className="wheel-slot-num">{e.slot % 10}</span>;
  if (!e.dual) return <Thumb url={url} size={size} />;
  // Two of it: the picture twice, the left one mirrored.
  return (
    <span className="wheel-pair" style={{ width: size * 1.3, height: Math.round(size * 0.6) }}>
      <Thumb url={url} size={Math.round(size * 0.75)} flip className="left" />
      <Thumb url={url} size={Math.round(size * 0.75)} className="right" />
    </span>
  );
}

export function WeaponWheel({ view, onPick }: { view: WheelView; onPick?: (id: string) => void }) {
  const n = view.entries.length;
  // Fewer entries: bigger pictures and their names; many: pictures only (the middle names the one pointed at).
  const roomy = n <= 10;
  const radius = n <= 6 ? 150 : n <= 10 ? 175 : 200;
  const size = roomy ? 60 : 40;
  const lit = view.entries.find((e) => e.id === view.pick) ?? null;
  // A small screen (a phone): the whole wheel made smaller to fit.
  const across = radius * 2 + 120;
  const fit = typeof window === 'undefined' ? 1 : Math.min(1, (Math.min(window.innerWidth, window.innerHeight) * 0.94) / across);
  return (
    <div
      className="weapon-wheel"
      data-testid="weapon-wheel"
      role="listbox"
      aria-label="Weapon wheel"
      aria-activedescendant={lit ? `wheel-${lit.id}` : undefined}
    >
      <div className="wheel-ring" style={{ width: across, height: across, transform: fit < 1 ? `scale(${fit})` : undefined }}>
        {view.entries.map((e, i) => {
          const d = entryDirection(i, n);
          const cls = ['wheel-entry', e.state, e.id === view.pick ? 'lit' : '', e.id === view.current ? 'current' : '', e.dual ? 'dual' : '', e.kind]
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={e.id}
              id={`wheel-${e.id}`}
              type="button"
              role="option"
              aria-selected={e.id === view.pick}
              aria-disabled={e.state === 'locked'}
              className={cls}
              data-testid={`wheel-entry-${e.id}`}
              data-state={e.state}
              style={{ left: `calc(50% + ${d.x * radius}px)`, top: `calc(50% + ${d.y * radius}px)` }}
              onPointerDown={(ev) => {
                ev.stopPropagation();
                if (e.state !== 'locked') onPick?.(e.id);
              }}
              // Not a click on the game (that would take the mouse for looking around).
              onClick={(ev) => ev.stopPropagation()}
            >
              <Icon e={e} size={size} />
              {roomy && <span className="wheel-name">{e.name}</span>}
              {roomy && <span className="wheel-ammo">{ammoText(e)}</span>}
              {e.state === 'locked' && <Lock size={14} className="wheel-lock" aria-label="Locked" />}
            </button>
          );
        })}
        <div className="wheel-centre" data-testid="wheel-centre">
          {lit ? (
            <>
              <b data-testid="wheel-pick-name">{lit.name}</b>
              <span>{ammoText(lit)}</span>
              <span className="wheel-kind">
                {lit.dual ? 'Two, one in each hand' : KIND_NAMES[lit.kind]}
                {lit.state === 'empty' ? ` · ${(lit.note ?? 'no ammunition').toLowerCase()}` : ''}
                {lit.state === 'locked' ? ` · ${lit.note ?? 'locked'}` : ''}
              </span>
              <span className="wheel-help">{lit.id === view.current ? 'In hand' : 'Let go to take it'}</span>
            </>
          ) : (
            <span>No weapons</span>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The choice offered on picking up a second copy. `keyName`: the Dual-wield key's name on a keyboard (null: none, or a
 * controller or touch screen); `later`: how to change it later (the keys or buttons in use).
 */
export function DualOffer({
  name,
  keyName,
  later,
  onDual,
  onSeparate,
}: {
  name: string;
  keyName: string | null;
  later: string;
  onDual: () => void;
  onSeparate: () => void;
}) {
  return (
    <div className="dual-offer" data-testid="dual-offer" role="dialog" aria-label={`A second ${name.toLowerCase()}`}>
      <Swords size={16} />
      <span>
        A second <b>{name.toLowerCase()}</b>: hold one in each hand?
      </span>
      <button
        type="button"
        className="dual-offer-btn yes"
        data-testid="dual-offer-yes"
        onPointerDown={(e) => (e.stopPropagation(), onDual())}
        onClick={(e) => e.stopPropagation()}
      >
        {keyName && <kbd>{keyName}</kbd>} Dual-wield
      </button>
      <button
        type="button"
        className="dual-offer-btn"
        data-testid="dual-offer-no"
        onPointerDown={(e) => (e.stopPropagation(), onSeparate())}
        onClick={(e) => e.stopPropagation()}
      >
        Keep separate
      </button>
      <span className="dual-offer-later" data-testid="dual-offer-later">
        {later}
      </span>
    </div>
  );
}
