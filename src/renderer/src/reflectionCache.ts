import type { DiffractionInput, EntryRow } from '../../shared/types';
import { simulatePxrd, type PxrdPeak } from './pxrd';
interface Cached { entryKey:string; inputKey:string; input:DiffractionInput; wavelength:number; peaks:PxrdPeak[] }
/** Workspace-owned, bounded cache shared by displayed phases and Auto Match. */
export class ReflectionCache {
  private items=new Map<number,Cached>();
  clear() { this.items.clear(); }
  peek(entry:EntryRow,wavelength:number):Cached|undefined {
    const item=this.items.get(entry.id);
    return item?.entryKey===JSON.stringify(entry) && item.wavelength===wavelength ? item : undefined;
  }
  remember(entry:EntryRow,input:DiffractionInput,wavelength:number,peaks:PxrdPeak[]) {
    this.items.delete(entry.id);
    this.items.set(entry.id,{entryKey:JSON.stringify(entry),inputKey:JSON.stringify(input),input,wavelength,peaks});
    if(this.items.size>256) this.items.delete(this.items.keys().next().value!);
  }
  get(entry:EntryRow,input:DiffractionInput,wavelength:number):PxrdPeak[] {
    const cached=this.peek(entry,wavelength);
    if(cached?.inputKey===JSON.stringify(input)) return cached.peaks;
    const peaks=simulatePxrd(entry,input.atomSites,input.symmetryOperations,wavelength);
    this.remember(entry,input,wavelength,peaks);return peaks;
  }
}
