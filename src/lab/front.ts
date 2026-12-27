import type { Demo } from './model'
import { sandbox } from './front/shared'
import { attributes, ir, pipeline, postfix, precedence, translate } from './front/expression'
import { prediction, ll } from './front/prediction'
import { buffers, lex, lookahead, numberDfa, scope, tokenInfo } from './front/scanner'
import { accepts, construction, language, maximal, optimize } from './front/automata'
import { recovery } from './front/recovery'
import { derive, handles } from './front/derivation'
import { rewrite } from './front/rewrite'
import { slr, stronger } from './front/lrLessons'
import { ambiguity, yacc } from './front/actions'

const lessons:Record<string,Demo> = {
  '1.2':pipeline,
  '2.1':postfix, '2.2':precedence, '2.3':attributes, '2.4':prediction,
  '2.5':translate, '2.6':lookahead, '2.7':scope, '2.8':ir,
  '3.1':tokenInfo, '3.2':buffers, '3.3':language, '3.4':numberDfa, '3.5':lex,
  '3.6':accepts, '3.7':construction, '3.8':maximal, '3.9':optimize,
  '4.1':recovery, '4.2':derive, '4.3':rewrite, '4.4':ll, '4.5':handles,
  '4.6':slr, '4.7':stronger, '4.8':ambiguity, '4.9':yacc
}
export const frontDemos:Record<string,Demo> = Object.fromEntries(
  Object.entries(lessons).map(([id,demo])=>[id,sandbox(demo)])
)
