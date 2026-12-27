export function shuffledOrder(n:number,key:string){
  let seed=42
  for(const c of key)seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0
  const arr=Array.from({length:n},(_,i)=>i)
  for(let i=n-1;i>0;i--){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const k=(seed>>>8)%(i+1);[arr[i],arr[k]]=[arr[k],arr[i]]}
  return arr
}
