import type { EntryRow, AtomSiteRow, AtomSiteAnisotropicRow, SymmetryOperationRow } from '../shared/types';
import { ELEMENT_SYMBOLS } from '../shared/periodicTableData';
export interface RefinementSource { text: string; warnings: string[]; formula?: string; entryId?:number }

/** One value per line also permits CIF 1.1 semicolon text fields in loops. */
export function refinementCifToken(value:string|number|null):string {
  if(value===null) return '?';
  if(typeof value==='number') {
    if(!Number.isFinite(value)) throw new Error('Invalid non-finite CIF number.');
    return String(value);
  }
  if(typeof value!=='string' || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) throw new Error('Invalid CIF string.');
  const text=value.replace(/\r\n?/g,'\n');
  if(!text.includes("'")&&!text.includes('\n')) return `'${text}'`;
  if(!text.includes('"')&&!text.includes('\n')) return `"${text}"`;
  if(/^;/m.test(text)) throw new Error('CIF text beginning with a semicolon cannot be serialized safely.');
  return `;${text}\n;`;
}
function required(value:unknown,field:string):number {
  if(typeof value!=='number'||!Number.isFinite(value)) throw new Error(`Missing or invalid ${field}.`);
  return value;
}
function optional(value:number|null|undefined,field:string):number|null {
  return value==null ? null : required(value,field);
}
const U_KEYS=['u_11','u_22','u_33','u_12','u_13','u_23'] as const;
const B_KEYS=['b_11','b_22','b_33','b_12','b_13','b_23'] as const;
const B_TO_U=8*Math.PI**2;

/** Canonical refinement input from the imported model, never arbitrary source-file text.
 * Labels, species, cell, coordinates, occupancies and supported displacement tensors are retained.
 */
export function storedStructureCif(entry:EntryRow,atoms:AtomSiteRow[],symmetry:SymmetryOperationRow[],anisotropic:AtomSiteAnisotropicRow[]):string {
  const lengths=([['a','cell_a_angstrom','cell_a'],['b','cell_b_angstrom','cell_b'],['c','cell_c_angstrom','cell_c']] as const).map(([name,explicit,legacy])=>{
    const value=required(entry[explicit] ?? (entry[legacy]==null ? null : entry[legacy]*10),`unit cell length ${name}`);
    if(value<=0) throw new Error(`Invalid unit cell length ${name}.`);return value;
  });
  const angles=([['alpha','cell_angle_alpha'],['beta','cell_angle_beta'],['gamma','cell_angle_gamma']] as const).map(([name,key])=>{
    const value=required(entry[key],`unit cell angle ${name}`);
    if(value<=0||value>=180) throw new Error(`Invalid unit cell angle ${name}.`);return value;
  });
  const [ca,cb,cg]=angles.map(a=>Math.cos(a*Math.PI/180));
  if(1+2*ca*cb*cg-ca*ca-cb*cb-cg*cg<=0) throw new Error('Invalid unit cell volume.');
  if(typeof entry.space_group!=='string'||!entry.space_group.trim()||['?','.'].includes(entry.space_group.trim())) throw new Error('Unresolved space group: a Hermann–Mauguin symbol is required.');
  if(!atoms.length) throw new Error('Missing atomic sites required by the refinement engine.');
  const lines=[`data_refinement_${Number.isInteger(entry.id)&&entry.id>0?entry.id:'phase'}`];
  const tag=(name:string,value:string|number|null)=>lines.push(name,refinementCifToken(value));
  if(typeof entry.formula==='string'&&entry.formula.trim()) tag('_chemical_formula_sum',entry.formula.split(/(?=[A-Z])/).join(' '));
  for(let i=0;i<3;i++) tag('_cell_length_'+['a','b','c'][i],lengths[i]);
  for(let i=0;i<3;i++) tag('_cell_angle_'+['alpha','beta','gamma'][i],angles[i]);
  tag('_space_group_name_H-M_alt',entry.space_group);
  if(entry.sg_number !== null && entry.sg_number>0) {
    if(!Number.isInteger(entry.sg_number)||entry.sg_number>230) throw new Error('Invalid space group number.');
    tag('_space_group_IT_number',entry.sg_number);
  }
  if(symmetry.length) {
    lines.push('loop_','_space_group_symop_id','_space_group_symop_operation_xyz');
    symmetry.forEach((op,i)=>{
      if(typeof op.operation_xyz!=='string'||!op.operation_xyz.trim()) throw new Error(`Missing symmetry operation ${i+1}.`);
      lines.push(refinementCifToken(op.operation_id ?? String(i+1)),refinementCifToken(op.operation_xyz));
    });
  }
  const labels=atoms.map((a,i)=>a.site_label ?? `${a.type_symbol ?? 'Site'}${i+1}`);
  const uIso=atoms.map((a,i)=>{
    const u=optional(a.u_iso_or_equiv,`atom ${labels[i]} U_iso`),b=optional(a.b_iso_or_equiv,`atom ${labels[i]} B_iso`);
    if((u!==null&&u<0)||(b!==null&&b<0)) throw new Error(`Invalid displacement parameter for atom ${labels[i]}.`);
    // Gemmi ignores B if a U column exists but is '?'; serialize a single effective U column.
    return u ?? (b===null?null:b/B_TO_U);
  });
  const hasIso=uIso.some(u=>u!==null);
  lines.push('loop_',...['label','type_symbol','fract_x','fract_y','fract_z','occupancy',...(hasIso?['U_iso_or_equiv']:[])].map(k=>'_atom_site_'+k));
  atoms.forEach((a,i)=>{
    const label=labels[i];
    if(typeof label!=='string'||!label.trim()||['?','.'].includes(label)) throw new Error(`Invalid atom label at site ${i+1}.`);
    const symbol=typeof a.type_symbol==='string' ? a.type_symbol.match(/^([A-Z][a-z]?)(?:\d*[+-]|[+-]\d+|\d+)?$/)?.[1] : undefined;
    if(!symbol||![...ELEMENT_SYMBOLS,'D','T'].includes(symbol as typeof ELEMENT_SYMBOLS[number])) throw new Error(`Missing or unknown element at atom ${label}.`);
    const coordinates=[a.fract_x,a.fract_y,a.fract_z].map((v,j)=>required(v,`fractional coordinate ${'xyz'[j]} at atom ${label}`));
    const occupancy=required(a.occupancy,`occupancy at atom ${label}`);
    if(occupancy<0||occupancy>1.5) throw new Error(`Invalid occupancy at atom ${label}; RietX supports 0–1.5.`);
    lines.push(...[label,a.type_symbol!,...coordinates,occupancy,...(hasIso?[uIso[i]]:[])].map(refinementCifToken));
  });
  const tensors=anisotropic.flatMap(a=>{
    if(!labels.includes(a.site_label)) throw new Error(`Displacement tensor has no matching atom ${a.site_label}.`);
    const u=U_KEYS.map(k=>optional(a[k],`${a.site_label} ${k}`)),b=B_KEYS.map(k=>optional(a[k],`${a.site_label} ${k}`));
    if([...u,...b].every(v=>v===null)) return [];
    const tensor=u.every(v=>v!==null)?u:b.every(v=>v!==null)?b.map(v=>v!/B_TO_U):null;
    if(!tensor) throw new Error(`Incomplete anisotropic displacement tensor at atom ${a.site_label}.`);
    if(tensor.slice(0,3).some(v=>v!<0)) throw new Error(`Invalid anisotropic displacement tensor at atom ${a.site_label}.`);
    return [{label:a.site_label,values:tensor}];
  });
  if(tensors.length) {
    lines.push('loop_','_atom_site_aniso_label',...U_KEYS.map(k=>'_atom_site_aniso_'+k));
    tensors.forEach(a=>lines.push(refinementCifToken(a.label),...a.values.map(refinementCifToken)));
  }
  return lines.join('\n')+'\n';
}
