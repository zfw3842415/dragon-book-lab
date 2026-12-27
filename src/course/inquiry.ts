import type {Values} from '@/lab/model'
export type Inquiry={params:Values;start:number;end:number;task:string;options:string[];why:string;watch:string}
const sets=import.meta.glob('./inquiries/*.json',{eager:true,import:'default'}) as Record<string,Record<string,Inquiry>>
export const inquiries:Record<string,Inquiry>=Object.assign({},...Object.values(sets))
