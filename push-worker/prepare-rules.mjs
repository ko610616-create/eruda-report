// Produce a deployable file from the actual release, without publishing anything.
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {pathToFileURL} from 'node:url';

const begin = '// BEGIN ERUDA PUSH RULES', end = '// END ERUDA PUSH RULES';
const protectedRoots = new Set(['pushConfig','pushDevices','pushReads','pushSent','pushBroadcasts','pushBroadcastTests',
  'pushBroadcastTemplates','pushBroadcastResults','pushBroadcastTestResults','pushBroadcastState','schoolNotices','schoolNoticeReads']);
const scanner = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*"|\{[a-zA-Z_]\w*(?:=\*\*)?\}|[a-zA-Z_]\w*|[^\s]/g;

export function mergeRules(source, fragment) {
  // Remove only our previously generated, explicitly delimited section.
  const starts = source.split(begin).length - 1, ends = source.split(end).length - 1;
  if (starts !== ends || starts > 1 || (starts && source.indexOf(end) < source.indexOf(begin))) throw Error('푸시 규칙 구간이 손상되었습니다.');
  if (starts) source = source.slice(0,source.indexOf(begin)) + source.slice(source.indexOf(end)+end.length);
  const tokens = [...source.matchAll(scanner)].filter(m=>!m[0].startsWith('//')&&!m[0].startsWith('/*'));
  const stack = [], removals = [];
  let root, serviceCount = 0, pending, matchCount = 0;
  for (let i=0; i<tokens.length; i++) {
    const token = tokens[i][0], block = stack.at(-1);
    if (token === 'service') {
      if (stack.length || tokens[i+1]?.[0] !== 'cloud' || tokens[i+2]?.[0] !== '.' || tokens[i+3]?.[0] !== 'firestore') throw Error('예상하지 못한 서비스');
      serviceCount++; pending = {type:'service'}; continue;
    }
    if (token === 'match') {
      const start = tokens[i].index;
      let path = '';
      while (++i < tokens.length && tokens[i][0] !== '{') path += tokens[i][0];
      if (!path.startsWith('/') || i===tokens.length) throw Error('지원하지 않는 match 경로');
      let node = {type:'match', start, path};
      if (block?.type === 'service') {
        if (root || path !== '/databases/{database}/documents') throw Error('상위 규칙 중첩을 확인하세요: '+path);
        node.type='database'; root=node;
      } else if (block?.type === 'database') {
        const prefix = path.split('/')[1];
        if (prefix.startsWith('{')) node.broad = true;
        else if (protectedRoots.has(prefix)) node.replace = true;
      } else if (!block || block.type !== 'match') throw Error('지원하지 않는 중첩 규칙');
      stack.push(node); matchCount++; continue;
    }
    if (token === 'allow' && (['service','database'].includes(block?.type) || stack.some(s=>s.broad))) {
      let rule='';
      while (i<tokens.length && tokens[i][0] !== ';') rule += tokens[i++][0];
      if (!rule.endsWith(':iffalse')) throw Error('푸시 경로에 겹칠 수 있는 광범위한 allow가 있습니다. 기존 규칙을 컬렉션별로 제한하세요.');
    } else if (token === '{') {
      stack.push(pending || {type:'other'}); pending=null;
    } else if (token === '}') {
      if (!block) throw Error('규칙 괄호 불일치');
      block.close=tokens[i].index; stack.pop();
      if (block.replace) removals.push([block.start,block.close+1]);
    }
  }
  if (stack.length || serviceCount !== 1 || !root?.close || !matchCount) throw Error('배포용 데이터베이스 규칙을 확인할 수 없습니다.');
  let prefix = source.slice(0,root.close);
  for (const [a,b] of removals.reverse()) prefix=prefix.slice(0,a)+prefix.slice(b);
  return prefix.trimEnd()+'\n\n    '+begin+'\n'+fragment.trim().split('\n').map(s=>'    '+s).join('\n')+
    '\n    '+end+'\n  '+source.slice(root.close);
}

async function main() {
  const [out, base] = process.argv.slice(2);
  if (!out) throw Error('Usage: node prepare-rules.mjs OUTPUT_DIRECTORY [EXPORTED_LIVE_RULES]');
  let source, release='console-export';
  if (base) source = await readFile(base,'utf8');
  else {
    const {initializeApp, applicationDefault, deleteApp} = await import('firebase-admin/app');
    const {getSecurityRules} = await import('firebase-admin/security-rules');
    const app = initializeApp({credential:applicationDefault(),projectId:'eruda-report'});
    try {
      const ruleset = await getSecurityRules(app).getFirestoreRuleset();
      if (ruleset.source.length !== 1) throw Error('여러 파일로 구성된 규칙은 기존 소스를 확인하세요.');
      source=ruleset.source[0].content; release=ruleset.name;
    } finally { await deleteApp(app); }
  }
  const merged = mergeRules(source, await readFile(new URL('rules-fragment.txt',import.meta.url),'utf8'));
  const dir = resolve(out); await mkdir(dir,{recursive:true});
  // Use a fresh output directory; never overwrite an operator's rules or prior backup.
  await writeFile(join(dir,'before.rules'),source,{flag:'wx'});
  await writeFile(join(dir,'firestore.rules'),merged,{flag:'wx'});
  await writeFile(join(dir,'firebase.json'),JSON.stringify({firestore:{rules:'firestore.rules'}},null,2)+'\n',{flag:'wx'});
  console.log('기준 규칙 '+release+' · 기존 규칙 백업과 배포용 firestore.rules 생성 완료');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
