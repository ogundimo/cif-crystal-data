import {simulatePxrd} from './pxrd';
import type {EntryRow,DiffractionInput} from '../../shared/types';
self.onmessage=(event:MessageEvent<{entry:EntryRow;input:DiffractionInput;wavelength:number}>)=>{
 try {const {entry,input,wavelength}=event.data;self.postMessage({peaks:simulatePxrd(entry,input.atomSites,input.symmetryOperations,wavelength)});}
 catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}
};
