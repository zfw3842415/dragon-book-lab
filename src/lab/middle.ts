import type { Demo } from './model'
import { checked } from './middle/shared'
import { attributes } from './middle/attributes'
import { intermediate } from './middle/intermediate'
import { control } from './middle/control'
import { storage } from './middle/storage'
import { collection } from './middle/collection'
import { machines } from './middle/machines'
import { blocks } from './middle/blocks'
import { registers } from './middle/registers'
import { selection } from './middle/selection'

const sections = {
  ...attributes, ...intermediate, ...control, ...storage, ...collection,
  ...machines, ...blocks, ...registers, ...selection,
}

export const middleDemos: Record<string, Demo> = Object.fromEntries(
  Object.entries(sections).map(([id,demo])=>[id,checked(demo)]),
)
