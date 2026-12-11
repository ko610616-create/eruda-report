// Delete only the explicitly selected, captured photo IDs. Retry failed operations only.
export function makeDeleteJobs(ids,isShared,recipients){
  return [...new Set(ids)].map(id=>({id,tasks:(isShared(id)?[null]:recipients).map(student=>({student,done:false,pending:null,error:''}))}));
}
export async function runDeleteJobs(jobs,{active,remove,wait,onChange,parallel=4}){
  const pending=jobs.flatMap(job=>job.tasks.filter(t=>!t.done).map(task=>({job,task})));
  for(let i=0;i<pending.length;i+=parallel){
    if(!active())break;
    const chunk=pending.slice(i,i+parallel);
    await Promise.all(chunk.map(async ({job,task})=>{
      if(!active())return;
      try{
        if(!task.pending){
          const p=Promise.resolve().then(()=>{if(!active())throw Error('계정 또는 화면 변경');return remove(job.id,task.student)});
          task.pending=p;
          p.catch(()=>{if(task.pending===p)task.pending=null});
        }
        await wait(task.pending);
        task.done=true;task.pending=null;task.error='';
      }catch(e){task.error=e?.code==='timeout'?'서버 응답 대기':e?.message||e?.code||'삭제 실패'}
    }));
    onChange();
    // Avoid adding new offline writes while an earlier write is still unconfirmed.
    if(chunk.some(({task})=>!task.done&&task.pending))break;
  }
  return jobs.filter(job=>job.tasks.length&&job.tasks.every(t=>t.done)).map(job=>job.id);
}
