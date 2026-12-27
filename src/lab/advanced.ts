import type {Demo} from './model'
import {checked} from './advanced/common'
import {optimization} from './advanced/optimization'
import {scheduling} from './advanced/scheduling'
import {locality} from './advanced/locality'
import {parallel} from './advanced/parallel'
import {procedures} from './advanced/procedures'
import {relations} from './advanced/relations'
import {fields} from './advanced/fields'
import {dispatch} from './advanced/dispatch'
import {context} from './advanced/context'
import {bdd} from './advanced/bdd'

const lessons:Record<string,Demo> = {
  ...optimization, ...scheduling, ...locality, ...parallel,
  '12.1':procedures.calls, '12.2':procedures.effects, '12.3':relations,
  '12.4':fields, '12.5':dispatch, '12.6':context, '12.7':bdd
}

export const advancedDemos:Record<string,Demo> = Object.fromEntries(
  Object.entries(lessons).map(([id,demo])=>[id,checked(demo)])
)
