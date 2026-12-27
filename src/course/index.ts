import {chapterOf, plan, type Chapter, type Section, type Summary} from './outline'
export * from './outline'

import ch1 from './notes/1.json'
import ch2 from './notes/2.json'
import ch3 from './notes/3.json'
import ch4 from './notes/4.json'
import ch5 from './notes/5.json'
import ch6 from './notes/6.json'
import ch7 from './notes/7.json'
import ch8 from './notes/8.json'
import ch9 from './notes/9.json'
import ch10 from './notes/10.json'
import ch11 from './notes/11.json'
import ch12 from './notes/12.json'
import chA from './notes/A.json'
import chB from './notes/B.json'
import metafront from './notes/meta-front.json'
import metamiddle from './notes/meta-middle.json'
import metaadvanced from './notes/meta-advanced.json'
import metaA from './notes/meta-A.json'
import metaB from './notes/meta-B.json'

const notes={'1':ch1,'2':ch2,'3':ch3,'4':ch4,'5':ch5,'6':ch6,'7':ch7,'8':ch8,'9':ch9,'10':ch10,'11':ch11,'12':ch12,'A':chA,'B':chB} as unknown as Record<string,Section[]>
export const chapters:Chapter[]=plan.map(([id,title,short,page,end])=>({
  id,title,short,page,end,sections:notes[id]
}))
export const summaries={...metafront,...metamiddle,...metaadvanced,...metaA,...metaB} as unknown as Record<string,Summary>
export const sections = chapters.flatMap(c=>c.sections)
export const allTopics = sections.flatMap(s=>s.topics)
export const allQuestions = sections.flatMap(section=>section.quiz.map((q,i)=>({section,q,key:section.id+'-'+i})))
export const getSection = (id:string) => sections.find(s=>s.id===id) ?? sections[0]
export const getChapter = (id:string) => chapters.find(c=>c.id===chapterOf(id)) ?? chapters[0]
export const keyForTopic = (id:string) => 'topic-'+id
