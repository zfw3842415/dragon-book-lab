import {introDemos} from './intro'
import type {Demo} from './model'
import {sections} from '@/course'
export * from './model'
import {frontDemos} from './front'
import {middleDemos} from './middle'
import {advancedDemos} from './advanced'
import {appendixDemos} from './appendix'
import {linearDemo} from './linear'

export const registry:Record<string,Demo>={...introDemos,...frontDemos,...middleDemos,...advancedDemos,...appendixDemos,'B.1':linearDemo}
export const labList = sections.filter(s=>registry[s.id])
