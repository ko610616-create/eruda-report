// One Firestore document per shared photo; no change to personal report storage.
export const STORY_BATCH_LIMIT=50;
export function createStoryBatch(files,makeId){
  if(!files.length||files.length>STORY_BATCH_LIMIT)throw Error('사진은 한 번에 1~50장까지 선택할 수 있어요.');
  return Array.from(files,file=>({file,name:file.name||'사진',id:makeId(),state:'queued',story:null,pending:null,error:''}));
}
export async function runStoryBatch(items,{active,prepare,write,wait,onChange}){
  for(const item of items){
    if(!active())break;
    if(item.state==='done')continue;
    item.state='preparing';item.error='';onChange();
    try{
      if(!item.story)item.story=await prepare(item);
    }catch(e){item.state='failed';item.error=e?.message||e?.code||'사진 변환 실패';onChange();continue}
    if(!active()){item.state='queued';onChange();break}
    item.state='saving';onChange();
    try{
      if(!item.pending){
        const p=Promise.resolve().then(()=>write(item.story));item.pending=p;
        p.catch(()=>{if(item.pending===p)item.pending=null});
      }
      await wait(item.pending);
      item.state='done';item.file=null;item.pending=null;
      onChange();
    }catch(e){
      item.state='failed';item.error=e?.code==='timeout'?'서버 응답 대기 · 다시 시도하면 기존 요청을 확인해요.':e?.message||e?.code||'저장 실패';onChange();
      // Do not accumulate pending offline Firestore writes. Reuse the same promise on retry.
      if(e?.code==='timeout')break;
    }
  }
  return items.filter(i=>i.state==='done').length;
}
