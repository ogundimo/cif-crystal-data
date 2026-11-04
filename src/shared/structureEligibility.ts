import type { AtomSiteRow, DiffractionInput, EntryRow } from './types';
import type { CifEntry } from '../parser/cifParser';
import { hasCompleteSymmetry } from '../parser/deriveComposition';
import { ELEMENT_SYMBOLS } from './periodicTableData';

export const INCOMPLETE_STRUCTURE = 'PXRD simulation unavailable: incomplete crystal structure';
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
export function hasValidCell(entry: EntryRow): boolean {
  const lengths = [entry.cell_a_angstrom ?? (entry.cell_a === null ? null : entry.cell_a * 10),
    entry.cell_b_angstrom ?? (entry.cell_b === null ? null : entry.cell_b * 10),
    entry.cell_c_angstrom ?? (entry.cell_c === null ? null : entry.cell_c * 10)];
  const angles = [entry.cell_angle_alpha, entry.cell_angle_beta, entry.cell_angle_gamma];
  if (!lengths.every(n => finite(n) && n > 0) || !angles.every(n => finite(n) && n > 0 && n < 180)) return false;
  const [a,b,c] = angles.map(n => Math.cos(n! * Math.PI / 180));
  return 1-a*a-b*b-c*c+2*a*b*c > 1e-12;
}
export function hasValidSites(sites: AtomSiteRow[]): boolean {
  return sites.length > 0 && sites.every(site => {
    const symbol = (site.type_symbol ?? site.site_label)?.match(/^([A-Z][a-z]?)/)?.[1];
    return !!symbol && ELEMENT_SYMBOLS.includes(symbol as typeof ELEMENT_SYMBOLS[number]) &&
      [site.fract_x,site.fract_y,site.fract_z].every(finite) && finite(site.occupancy) && site.occupancy >= 0 && site.occupancy <= 1;
  }) && sites.some(site => site.occupancy! > 0);
}
export function isPxrdEligible(entry: EntryRow, input: DiffractionInput): boolean {
  return hasValidCell(entry) && hasValidSites(input.atomSites) && hasCompleteSymmetry(
    input.symmetryOperations.map(op => ({operationId:op.operation_id,operationXyz:op.operation_xyz})), entry.sg_number);
}
/** Import uses the same eligibility decision as the renderer, without changing stored fields. */
export function isParsedPxrdEligible(entry: CifEntry): boolean {
  return isPxrdEligible({cell_a:entry.cell_a,cell_b:entry.cell_b,cell_c:entry.cell_c,
    cell_a_angstrom:entry.cellAAngstrom,cell_b_angstrom:entry.cellBAngstrom,cell_c_angstrom:entry.cellCAngstrom,
    cell_angle_alpha:entry.cellAlpha,cell_angle_beta:entry.cellBeta,cell_angle_gamma:entry.cellGamma,sg_number:entry.sg_number} as EntryRow,
    {atomSites:entry.atomSites.map(site => ({type_symbol:site.typeSymbol,site_label:site.siteLabel,
      fract_x:site.fractX,fract_y:site.fractY,fract_z:site.fractZ,occupancy:site.occupancy} as AtomSiteRow)),
      symmetryOperations:entry.symmetryOperations.map((op,index) => ({id:index,entry_id:0,operation_order:index,operation_id:op.operationId,operation_xyz:op.operationXyz}))});
}
