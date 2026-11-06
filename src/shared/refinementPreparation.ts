export interface RefinementPreparationFailure {
  calculatedEligible?:boolean;
  kind?:'dispersion'; issues?:{phase:number;phaseName:string;element:string;line:number|null;wavelength:number;energyKeV:number;reason:string}[];
  message:string; details:string; phase?:number; entryId?:number|null; path?:string; line?:number; column?:number;
}
export type RietxGuiStartupResult = {url:string;folder:string} | {error:RefinementPreparationFailure};
