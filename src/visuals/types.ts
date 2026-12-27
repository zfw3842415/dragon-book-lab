import type {Frame,Values,Figure} from '@/lab/model'
import type {ReactNode} from 'react'

export interface VisualProps<K extends Figure['kind']=Figure['kind']> {
  id: string
  fig: Extract<Figure,{kind:K}>
  frames: Frame[]
  index: number
  previous: number
  values: Values
  playing: boolean
  speed: number
  reduced: boolean
  jump: (index:number) => void
  change: (values:Values) => void
  tune?: (params:Values) => void
  pause: () => void
  fallback: ReactNode
}
