/**
 * ENV (owner, 2026-12-13, section 4): levels under a generated map (basements, sewers, tunnels, bunkers, car parks,
 * labs, mines, caves), reached by real stairs from the map above.
 *
 * Runs once a map has been made and passed its checks, only when the map asks for it (absent: never called, the map as
 * before). Its own random stream.
 *
 * CONTRACT (filled in by the UND builder):
 * - In: the finished result, its options, the generator context, and the generator itself (passed in, so this module
 *   does not import index.ts).
 * - Out: the result with floors added below the ground floor (negative elevation; level.floors stays sorted bottom to
 *   top), each joined to the floor above by stairs built with the editor's own stairs, every walkable cell of them
 *   reachable from the map above and leading back; their enemies and supplies placed; and a report.
 * - Nothing on the floors above moves except the cells the stairwell opens. A level that cannot be joined safely is
 *   left out with a plain note (the map is then exactly the map above).
 */
import type { GenContext, GenOptions, GenResult } from './index';
import type { Rng } from '../../music/rng';
import type { EnvReport } from './envgen';

export interface UndergroundInput {
  result: GenResult;
  options: GenOptions;
  ctx: GenContext;
  generate: (raw: Partial<GenOptions>, ctx: GenContext) => GenResult;
  rng: Rng;
}

export interface UndergroundResult {
  result: GenResult;
  report: Pick<EnvReport, 'underground' | 'notes'>;
}

export function addUnderground(i: UndergroundInput): UndergroundResult {
  return { result: i.result, report: { underground: [], notes: [] } };
}
