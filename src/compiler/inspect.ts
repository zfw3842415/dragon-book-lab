import { type Stmt,type Expr, typeName } from './parser'
export type TreeNode=Stmt|Expr
export function children(node:TreeNode):TreeNode[]{
  switch(node.kind){
    case 'block':return node.items
    case 'assign':return [node.target,node.value]
    case 'if':return node.otherwise?[node.test,node.then,node.otherwise]:[node.test,node.then]
    case 'while':return [node.test,node.body]
    case 'do':return [node.body,node.test]
    case 'access':return node.indices
    case 'unary':return [node.arg]
    case 'binary':return [node.left,node.right]
    default:return []
  }
}
export function walkAST(root:TreeNode): TreeNode[]{
  const result:TreeNode[]=[]
  const visit=(node:TreeNode)=>{children(node).forEach(visit);result.push(node)}
  visit(root);return result
}
export function nodeLabel(n:TreeNode):string{
  switch(n.kind){
    case 'binary':case 'unary':return n.op
    case 'assign':return '='
    case 'literal':return n.at.word
    case 'access':return n.symbol.key+'[ ]'.repeat(n.indices.length)
    case 'empty':return '空语句'
    case 'block':return '程序块'
    case 'do':return 'do · while'
    default:return n.kind
  }
}
export function nodeInfo(n:TreeNode):string{
  switch(n.kind){
    case 'access':return typeName(n.symbol)+' · 偏移 '+n.symbol.offset
    case 'block':return n.locals.length+' 个声明 · '+n.items.length+' 条语句'
    case 'binary':case 'unary':case 'literal':return n.type
    case 'assign':return '写入 '+n.target.type
    case 'if':return n.otherwise?'双分支':'单分支'
    case 'while':return '先判断，再执行'
    case 'do':return '先执行，再判断'
    case 'break':return '退出最内层循环'
    default:return '无动作'
  }
}
export function treeRows(root:TreeNode){
  const list:{node:TreeNode;depth:number;parent:number;end:number}[]=[]
  const visit=(node:TreeNode,depth=0,parent=-1)=>{
    const id=list.length, row={node,depth,parent,end:id}
    list.push(row)
    children(node).forEach(n=>visit(n,depth+1,id))
    row.end=list.length-1
  }
  visit(root)
  return list
}
