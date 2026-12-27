export type Values = Record<string,string>
export type Control = {
  key:string; label:string; initial:string; values?:string[]; hint?:string
  kind?: 'code'|'text'|'number'; min?:number; max?:number; maxLength?:number
}
export type Example = {label:string; params:Values}
export type Tone = 'blue'|'teal'|'amber'|'rose'|'violet'|'gray'
export type Row = {label:string; cells:string[]; mark?:number[]; tone?:Tone; note?:string}
export type Node = {id:string; label:string; x:number; y:number; note?:string; tone?:Tone; active?:boolean; done?:boolean; shape?:'circle'|'rect'|'diamond'; final?:boolean; jump?:number}
export type Edge = {from:string; to:string; label?:string; active?:boolean; bend?:number; dashed?:boolean}
export type Figure =
 | {kind:'machine'; mode:number; highlight:number; labels:string[]; output?:number; links?:number[]}
 | {kind:'flow'; blocks:[string,string,string?][]; active:number; value?:string; sub?:string; jump?:boolean}
 | {kind:'trace'; rows:Row[]; caption?:string; source?:string[]; cursor?:number[]; footer?:string}
 | {kind:'graph'; nodes:Node[]; edges:Edge[]; caption?:string; footer?:string; plain?:boolean; source?:string[]; cursor?:number[]}
 | {kind:'table'; head:string[]; data:string[][]; active?:number[][]; row?:number; caption?:string; footer?:string; tone?:Tone}
 | {kind:'memory'; slots:{label:string; tone?:Tone; hot?:boolean; length?:number}[]; title:string; footer?:string; vertical?:boolean; side?:Row[]}
 | {kind:'matrix'; w:number; h:number; active:number[]; visited?:number[]; labels?:string[]; caption?:string; footer?:string; sizes?:[string,string]; second?:{w:number; h:number; active:number[]; visited?:number[]; labels?:string[]; title?:string}; title?:string}
export type Frame = { title:string; text:string; fig:Figure; label?:string }
export type Demo = {
  title:string; how?:string; controls?:Control[]; presets?:Example[]; intro?:string
  build:(v:Values)=>Frame[]
}
export const step = (title:string,text:string,fig:Figure,label?:string):Frame=>({title,text,fig,label})
export function select(label:string,values:string[],key='mode',initial=values[0]):Control{
  return {key,label,initial,values}
}
export function input(label:string,initial:string,hint?:string,key='source',maxLength=90):Control{
  return {label,initial,key,hint,kind:'text',maxLength}
}
export function num(label:string,initial:number,min:number,max:number,key='n'):Control{
  return {label,key,initial:String(initial),min,max,kind:'number'}
}
export function defaults(d:Demo):Values{
  return Object.fromEntries((d.controls||[]).map(c=>[c.key,c.initial]))
}
export const row = (label:string,cells:string[]|string,mark:number[] = [],tone:Tone='blue',note?:string):Row=>({label,cells:typeof cells==='string'?[cells]:cells,mark,tone,note})
export const trace = (rows:Row[],caption?:string,footer?:string):Figure=>({kind:'trace',rows,caption,footer})
export const table = (head:string[],data:string[][],row?:number,caption?:string,footer?:string,active?:number[][]):Figure=>({kind:'table',head,data,row,caption,footer,active})
export const range = (n:number)=>Array.from({length:Math.max(0,n)},(_,i)=>i)
export function ensure(condition:unknown, message:string):asserts condition{
  if(!condition) throw new Error(message)
}
export function parseInts(source:string,min=1,max=10,limit=999){
  const parts=source.trim().split(/[,，\s]+/)
  ensure(parts.length>=min && parts.length<=max && parts.every(v=>/^-?\d+$/.test(v) && Math.abs(+v)<=limit),'请输入 '+min+' 至 '+max+' 个整数，用空格隔开，绝对值不超过 '+limit+'。')
  return parts.map(Number)
}
export const fmt = (xs:Iterable<unknown>)=>'{' + Array.from(xs).join(', ') + '}'
export type StoryBeat = [title:string, value:string, explanation:string, icon?:string]
export type StoryCase = [name:string, beats:StoryBeat[], line?:string]
export function story(title:string, ...cases:StoryCase[]):Demo{
  return {title, controls:cases.length>1?[select('情境',cases.map(c=>c[0]))]:[],
    build:({mode})=>{
      const [name,beats,line] = cases.find(c=>c[0]===mode)??cases[0]
      const blocks=beats.map(([t,v,,i])=>[t,v,i] as [string,string,string?])
      return beats.map(([t,v,ex],i)=>step(t,ex,{kind:'flow',blocks,active:i,value:v,sub:line??name,jump:true}))
    }}
}
