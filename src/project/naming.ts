/**
 * SAVE (owner, 2026-12-12: "When a user changes the game or project name and saves it, the saved file can continue
 * using the default name 'My Game'"): a project has two names, its own (what Save, Open and Backup use) and its game's
 * title (what the title screen and exports use). They start the same. The game's name could be changed in Map
 * properties, the Export window and the Game Generator without the project's: Save then kept "My Game" while exports
 * took the new title. Now the two move together while they are together (or the project is still "My Game").
 */
import type { Project } from './types';

/** A new project's suggested name (the New project window). */
export const DEFAULT_PROJECT_NAME = 'My Game';

/** Does the project's name go along with its game's title: the same, or still the default name? */
export function nameFollowsTitle(p: Pick<Project, 'name' | 'settings'>): boolean {
  return p.name === (p.settings.title || p.name) || p.name.trim() === DEFAULT_PROJECT_NAME;
}

/** The project with this game title; its own name changes with it when it goes along with the title. */
export function withGameTitle(p: Project, title: string): Project {
  const clean = title.trim().slice(0, 120);
  const name = clean && nameFollowsTitle(p) ? clean : p.name;
  if (p.settings.title === title && p.name === name) return p;
  return { ...p, name, settings: { ...p.settings, title } };
}

/**
 * The name a project still called "My Game" should have: its game's own title, when it has one (projects made before
 * the fix), or null when it is fine as it is.
 */
export function titleNameFor(p: Pick<Project, 'name' | 'settings'>): string | null {
  const title = (p.settings.title ?? '').trim();
  return p.name.trim() === DEFAULT_PROJECT_NAME && title && title !== DEFAULT_PROJECT_NAME ? title.slice(0, 120) : null;
}
