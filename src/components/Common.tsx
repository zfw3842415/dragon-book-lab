import { type ReactNode, type ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
export function Tool({label,children,className,tip,...props}:ComponentProps<typeof Button>&{label:string;tip?:string}){
  return <Tooltip><TooltipTrigger asChild><Button type="button" size="icon" variant="ghost" className={cn('tool',className)} aria-label={label} {...props}>{children}</Button></TooltipTrigger><TooltipContent sideOffset={5}>{tip??label}</TooltipContent></Tooltip>
}
export function Pane({open,title,description,className,close,children,hideHeading=false}:{open:boolean;title:string;description?:string;className?:string;close:()=>void;children:ReactNode;hideHeading?:boolean}){
  return <Dialog open={open} onOpenChange={v=>{if(!v)close()}}>
    <DialogContent className={cn('pane',className)}>
      <div className={hideHeading?'sr-only':'pane-heading'}><DialogTitle>{title}</DialogTitle>{description?<DialogDescription>{description}</DialogDescription>:<DialogDescription className="sr-only">{title}</DialogDescription>}</div>
      {children}
    </DialogContent>
  </Dialog>
}
export function ProgressBar({done,total}:{done:number;total:number}){
  return <div role="progressbar" className="progress-line" aria-label="学习进度" aria-valuenow={done} aria-valuemin={0} aria-valuemax={total}><span style={{width:(100*done/Math.max(1,total))+'%'}}/></div>
}
export function Logo(){
  return <svg viewBox="0 0 38 40" fill="none" aria-hidden="true" className="brand-mark">
    <defs>
      <linearGradient x1="6" y1="1" x2="30" y2="29" gradientUnits="userSpaceOnUse" id="blue-book"><stop stopColor="#55b7ff"/><stop offset=".62" stopColor="#1378ff"/><stop offset="1" stopColor="#0b57e6"/></linearGradient>
      <linearGradient id="back-book" x1="0" x2="1" y2=".5"><stop stopColor="#0753da"/><stop offset="1" stopColor="#469fff"/></linearGradient>
    </defs>
    {[16,8,0].map((y,i)=><g transform={'translate(0 '+y+')'} key={i}>
      <path d="M2 10.5 17.3 2.8Q19 1.9 20.7 2.8L36 10.5Q37.6 11.25 36 12.5L20.7 20.2Q19 21 17.3 20.2L2 12.5Q.4 11.35 2 10.5Z" fill={i===2?'url(#blue-book)':'url(#back-book)'} stroke="#fff" strokeWidth="1.1"/>
    </g>)}
    <path d="m14 9-4 2 4 2m10-4 4 2-4 2m-3-6-4 8" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
}
