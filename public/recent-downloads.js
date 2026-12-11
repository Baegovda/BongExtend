(() => {
 const $=id=>document.getElementById(id),icons=new Map(),samples=new Map();let items=[],limit=100,timer,sequence=0,menuId=null;
 const size=n=>!Number.isFinite(n)||n<0?'크기 확인 중':n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(2)} KB`:n<1073741824?`${(n/1048576).toFixed(2)} MB`:`${(n/1073741824).toFixed(2)} GB`;
 const report=message=>$('notice').textContent=message;
 function host(url){try{return new URL(url).hostname || '로컬 파일';}catch{return '주소 정보 없음';}}
 function date(item){const value=new Date(item.endTime||item.startTime);if(!Number.isFinite(+value))return '';return value.toLocaleDateString('ko-KR')===new Date().toLocaleDateString('ko-KR')?value.toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):value.toLocaleDateString('ko-KR',{month:'long',day:'numeric'});}
 async function icon(item,img){if(item.native){img.src=chrome.runtime.getURL('images/video-file.svg');return;}const key=item.id+':'+item.filename;if(!icons.has(key))icons.set(key,chrome.downloads.getFileIcon(item.id,{size:32}).catch(()=>null));const src=await icons.get(key);if(src&&img.isConnected)img.src=src;}
 // 줄 버튼 아이콘(일시정지·이어받기·취소·다시 받기·진행 상황). 글자는 마우스를 올리면 보이고 화면 읽기 프로그램도 읽어요.
 const ICONS={'일시정지':'<path d="M9 6v12M15 6v12"/>','이어받기':'<path d="M8 5.5v13l10.5-6.5z"/>','취소':'<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>','다시 받기':'<path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5"/>','진행 상황':'<path d="M4 19V11M10 19V6M16 19v-5M22 19V9" transform="translate(-1 0)"/>'};
 function action(container,label,fn){const button=document.createElement('button');button.type='button';if(ICONS[label]){button.className='row-icon';button.title=label;button.setAttribute('aria-label',label);button.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[label]}</svg>`;}else button.textContent=label;button.onclick=async()=>{button.disabled=true;try{await fn();await refresh();}catch{report('요청을 처리하지 못했어요. 파일 상태를 확인해 주세요.');}finally{button.disabled=false;}};container.append(button);}
 // 받는 중인 파일의 자세한 상태: 받은 크기 / 전체 크기 · 속도 · 남은 시간
 // 남은 시간은 hh:mm:ss 로 보여요(칸 제목이 '남은 시간'이에요).
 function remaining(sec){if(!Number.isFinite(sec)||sec<0)return '';sec=Math.max(1,Math.round(sec));const two=n=>String(n).padStart(2,'0');return `${two(Math.floor(sec/3600))}:${two(Math.floor(sec%3600/60))}:${two(sec%60)}`;}
 function progressText(item,speed){
  if(item.native){const pct=Math.floor(item.bytesReceived);return {short:`처리 중 ${pct}%`,long:`영상·음성 처리 중 ${pct}%`,size:'',speed:'',left:''};}
  const got=item.bytesReceived||0,total=item.totalBytes>0?item.totalBytes:0,pct=total?Math.min(100,Math.floor(got/total*100)):null;
  // size: 받은 크기 / 전체 크기(용량 현황), rate: 속도 · 남은 시간. 화면에서는 두 칸으로 따로 보여요.
  const sizeText=total?`${size(got)} / ${size(total)}`:got>0?`${size(got)} 받음 (전체 크기 모름)`:'서버에 연결하는 중';
  if(item.paused)return {short:pct==null?'일시정지':`${pct}%`,long:`일시정지 · ${total?`${size(got)} / ${size(total)}`:`${size(got)} 받음`}`,size:sizeText,speed:'일시정지',left:''};
  const speedText=speed>0?`${size(speed)}/s`:'';
  let left=NaN;const end=Date.parse(item.estimatedEndTime||'');if(Number.isFinite(end))left=(end-Date.now())/1000;else if(total&&speed>0)left=(total-got)/speed;
  const leftText=remaining(left);
  return {short:pct==null?(speed>0?`${size(speed)}/s`:'연결 중'):`${pct}%`,long:[sizeText,speedText,leftText].filter(Boolean).join(' · '),size:sizeText,speed:speedText||'속도 확인 중',left:leftText};
 }
 // 칸 제목 줄: 칸 사이 경계를 끌어 너비를 바꿔요(두 번 누르면 원래대로). 너비는 이 PC에 저장돼요.
 const COLS={host:['주소',104],size:['용량',112],speed:['속도',72],left:['남은 시간',64],state:['상태',52],time:['시간',38]},COL_KEY='bongextend.downloads.columns';
 let widths={};try{widths=JSON.parse(localStorage.getItem(COL_KEY)||'{}')||{};}catch{widths={};}
 const applyWidths=()=>{const list=$('list');for(const [key,[,base]] of Object.entries(COLS)){const w=Number(widths[key]);list.style.setProperty('--c-'+key,(Number.isFinite(w)&&w>=24?Math.min(480,w):base)+'px');}};
 const saveWidths=()=>{try{localStorage.setItem(COL_KEY,JSON.stringify(widths));}catch{}};
 const head=(()=>{const bar=document.createElement('div');bar.className='dl-head';bar.setAttribute('aria-hidden','true');const lead=document.createElement('span');lead.className='head-icon';const grid=document.createElement('div');grid.className='download-info';
  const name=document.createElement('span');name.className='head-name';name.textContent='파일';grid.append(name);
  for(const [key,[label]] of Object.entries(COLS)){const cell=document.createElement('span');cell.className='head-cell head-'+key;cell.textContent=label;const grip=document.createElement('span');grip.className='col-grip';grip.title='끌어서 칸 너비 바꾸기 · 두 번 누르면 원래대로';
   grip.onpointerdown=event=>{event.preventDefault();const start=event.clientX,width=cell.getBoundingClientRect().width,room=Math.max(0,name.getBoundingClientRect().width-90);grip.setPointerCapture(event.pointerId);bar.classList.add('resizing');
    grip.onpointermove=move=>{widths[key]=Math.round(Math.max(24,Math.min(480,width+room,width-(move.clientX-start))));/* 이름 칸이 90px 밑으로 줄지 않게 해요. */applyWidths();};
    grip.onpointerup=grip.onpointercancel=()=>{grip.onpointermove=grip.onpointerup=grip.onpointercancel=null;bar.classList.remove('resizing');saveWidths();};};
   grip.ondblclick=()=>{delete widths[key];applyWidths();saveWidths();};cell.append(grip);grid.append(cell);}
  const act=document.createElement('span');act.className='head-act';grid.append(act);const tail=document.createElement('span');tail.className='head-tail';bar.append(lead,grid,tail);return bar;})();
 applyWidths();
 function render(){const focused=document.activeElement,focusedRow=focused?.closest?.('.download-row'),focusId=focusedRow?.dataset.id,focusIndex=focusedRow?[...focusedRow.querySelectorAll('button')].indexOf(focused):-1;
 const term=$('search').value.trim().toLowerCase(),matched=items.filter(item=>`${item.filename} ${item.url}`.toLowerCase().includes(term)),fragment=document.createDocumentFragment();
 for(const item of matched.slice(0,limit)){
  const row=document.createElement('article');row.className='download-row';row.dataset.id=item.id;row.classList.toggle('missing',item.exists===false);
  const image=document.createElement('img');image.className='download-icon';image.alt='';image.src=chrome.runtime.getURL('images/file-fallback.svg');void icon(item,image);
  const info=document.createElement('div');info.className='download-info';const name=document.createElement('button');name.className='filename';name.textContent=item.filename.split(/[\\/]/).pop()||'이름 없는 파일';name.title=item.filename+' · '+(item.finalUrl||item.url||'PC 영상 다운로드');name.onclick=async()=>{if(item.native){if(item.state==='in_progress')await chrome.tabs.create({url:chrome.runtime.getURL('video-downloader.html')});else{await navigator.clipboard.writeText(item.filename);report('파일 경로를 복사했어요. 파일 탐색기 주소 칸에 붙여 넣을 수 있어요.');}return;}if(item.exists===false){report('파일을 찾을 수 없습니다.');return;}try{if(!(await chrome.permissions.contains({permissions:['downloads.open']}))&&!(await chrome.permissions.request({permissions:['downloads.open']})))return;await chrome.downloads.open(item.id);}catch{report('파일을 열지 못했어요. 관리자에서 저장 위치를 확인해 주세요.');}};
  const source=document.createElement('div');source.className='source';source.textContent=item.native?'PC 영상 다운로드':host(item.finalUrl||item.url);source.title=item.finalUrl||item.url;
  const meta=document.createElement('div');meta.className='meta';const state=document.createElement('span'),when=document.createElement('time');when.textContent=date(item);when.dateTime=item.endTime||item.startTime;
  if(item.exists===false){state.textContent='파일 없음';state.title='파일을 찾을 수 없습니다';state.className='error';}else if(item.state==='interrupted'){state.textContent='중단됨';state.title='다운로드가 중단됐어요. 다시 받기를 눌러 재시도할 수 있어요.';state.className='error';}else state.textContent=item.native?'저장 완료':'완료';
  // 칸: 이름 · 주소 · 용량 · 속도 · 남은 시간 · 상태 · 시간 · 버튼. 받는 중이 아닌 줄은 속도·남은 시간 칸이 비어 있어요.
  const sizeCell=document.createElement('div'),speedCell=document.createElement('div'),leftCell=document.createElement('div');sizeCell.className='size';speedCell.className='speed';leftCell.className='left';
  {const known=item.totalBytes>0?item.totalBytes:item.fileSize;if(!item.native&&known>0)sizeCell.textContent=size(known);}
  meta.append(state,when);info.append(name,source,sizeCell,speedCell,leftCell,meta);
  // 크롬이 '위험할 수 있는 파일'·'검사 필요'로 붙잡아 둔 다운로드: 100%에서 멈춘 채 저장도 실행도 안 돼요. 여기서 바로 정할 수 있게 해요.
  const hold=!item.native&&globalThis.BongDownloadDanger?.dangerHold(item);
  if(hold){state.textContent=hold.short;state.title=hold.detail;state.className=hold.kind==='scanning'?'':'error';source.textContent=hold.detail;source.title=hold.detail;row.classList.add('held');const actions=document.createElement('div');actions.className='row-actions';if(hold.canKeep)action(actions,'그래도 받기',async()=>{await chrome.downloads.acceptDanger(item.id);report('크롬 확인 창에서 "계속"을 누르면 저장돼요.');});action(actions,'버리기',()=>chrome.downloads.cancel(item.id));info.append(actions);}
  else if(item.state==='in_progress'){const progress=document.createElement('progress');progress.max=100;progress.value=item.totalBytes>0?Math.min(100,item.bytesReceived/item.totalBytes*100):0;if(item.totalBytes<=0)progress.removeAttribute('value');const speed=samples.get(item.id)?.speed,detail=progressText(item,speed);state.textContent=detail.short;state.title=detail.long;if(!item.native){sizeCell.textContent=detail.size;sizeCell.title=detail.long;speedCell.textContent=detail.speed;leftCell.textContent=detail.left;speedCell.title=leftCell.title=detail.long;row.classList.add('active');}progress.setAttribute('aria-label','다운로드 진행률');const actions=document.createElement('div');actions.className='row-actions';if(item.native){action(actions,'진행 상황',()=>chrome.tabs.create({url:chrome.runtime.getURL('video-downloader.html')}));action(actions,'취소',()=>chrome.runtime.sendMessage({type:'BONG_VIDEO',action:'cancel'}));}else{action(actions,item.paused?'이어받기':'일시정지',()=>item.paused?chrome.downloads.resume(item.id):chrome.downloads.pause(item.id));action(actions,'취소',()=>chrome.downloads.cancel(item.id));}info.append(progress,actions);}
  else if(item.state==='interrupted'||item.exists===false){const actions=document.createElement('div');actions.className='row-actions';action(actions,'다시 받기',()=>chrome.downloads.download({url:item.finalUrl||item.url}));info.append(actions);}
  // 줄마다 폴더 버튼: 누르면 파일 탐색기가 열리고 이 파일이 선택돼 있어요(chrome.downloads.show). PC 영상 다운로드·지워진 파일은 다운로드 폴더를 열어요.
  const folder=document.createElement('button');folder.type='button';folder.className='row-folder';const showsFile=!item.native&&item.exists!==false;folder.title=showsFile?'폴더에서 보기':'다운로드 폴더 열기';folder.setAttribute('aria-label',(showsFile?'폴더에서 보기: ':'다운로드 폴더 열기: ')+(item.filename.split(/[\\/]/).pop()||'파일'));
  folder.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
  folder.onclick=()=>{try{if(showsFile)chrome.downloads.show(item.id);else chrome.downloads.showDefaultFolder();}catch{report('폴더를 열지 못했어요.');}};
  // 줄마다 X 버튼: 누르면 '목록에서 지우기'와 '파일 삭제'를 골라요. 받는 중·확인 대기 줄에는 없어요.
  const removable=item.state!=='in_progress'&&!hold;if(removable){const x=document.createElement('button');x.type='button';x.className='row-remove';x.title='지우기';x.setAttribute('aria-label','지우기: '+(item.filename.split(/[\/]/).pop()||'파일'));x.setAttribute('aria-expanded',String(menuId===String(item.id)));
   x.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';x.onclick=event=>{event.stopPropagation();menuId=menuId===String(item.id)?null:String(item.id);render();};
   row.append(image,info,folder,x);if(menuId===String(item.id))row.append(removeMenu(item));}else{const spacer=document.createElement('span');spacer.className='row-spacer';row.append(image,info,folder,spacer);}
  if(!info.querySelector('.row-actions')){const actions=document.createElement('div');actions.className='row-actions';info.append(actions);}fragment.append(row);
 }const list=$('list');if(head.parentNode!==list)list.prepend(head);for(const old of [...list.children])if(old!==head)old.remove();list.append(fragment);head.hidden=!matched.length;list.classList.toggle('calm',!matched.slice(0,limit).some(item=>item.state==='in_progress'&&!item.native));$('empty').hidden=matched.length>0;$('empty').textContent=term?'검색 결과가 없어요. 파일 이름이나 주소를 바꿔 보세요.':'받은 파일이 없어요. 웹에서 파일을 받거나 위의 ‘영상 받기’를 눌러 시작해 보세요.';$('more').hidden=matched.length<=limit;$('more').textContent=`${Math.min(100,Math.max(0,matched.length-limit))}개 더 보기`;$('downloadCount').textContent=matched.length>limit?`${limit} / ${matched.length}개`:`${matched.length}개${term?' 검색 결과':''}`;
 if(focusId&&focusIndex>=0){const row=[...$('list').children].find(row=>row.dataset.id===focusId);(row?.querySelectorAll('button')[focusIndex]||row?.querySelector('button'))?.focus({preventScroll:true});}}
 // X 메뉴: 목록에서만 지우거나, 파일까지 PC에서 삭제해요(삭제는 한 번 더 물어봐요).
 function removeMenu(item){const menu=document.createElement('div');menu.className='row-remove-menu';menu.setAttribute('role','menu');menu.onclick=event=>event.stopPropagation();
  const add=(label,fn,danger)=>{const b=document.createElement('button');b.type='button';b.setAttribute('role','menuitem');b.textContent=label;if(danger)b.className='danger';b.onclick=async()=>{b.disabled=true;try{if(await fn()===false){b.disabled=false;return;}menuId=null;await refresh();}catch{menuId=null;report('지우지 못했어요. 크롬 다운로드 화면에서 지워 보세요.');render();}};menu.append(b);};
  add('목록에서 지우기',()=>forget(item));
  const canDelete=!item.native&&item.exists!==false&&item.state==='complete';if(canDelete)add('파일 삭제',async()=>{const name=item.filename.split(/[\/]/).pop()||'이 파일';if(!confirm(`'${name}' 파일을 PC에서 삭제할까요? 휴지통으로 가지 않아서 되돌릴 수 없어요.`))return false;
   await chrome.downloads.removeFile(item.id);await forget(item);report(`'${name}' 파일을 삭제했어요.`);},true);
  return menu;}
 async function forget(item){if(item.native){const key='core.video:history',id=String(item.id).replace(/^native:/,'');const saved=(await chrome.storage.local.get(key))[key]||[];await chrome.storage.local.set({[key]:saved.filter(record=>String(record.id)!==id)});return;}await chrome.downloads.erase({id:item.id});}
 document.addEventListener('click',()=>{if(menuId!==null){menuId=null;render();}});document.addEventListener('keydown',event=>{if(event.key==='Escape'&&menuId!==null){menuId=null;render();}});
 async function refresh(){const own=++sequence;try{const [next,saved]=await Promise.all([chrome.downloads.search({limit:0,orderBy:['-startTime']}),chrome.storage.local.get(['core.video:history','core.video:status'])]);
 for(const record of saved['core.video:history']||[]){if(typeof record.filename==='string'&&Number.isFinite(record.completedAt)&&!next.some(item=>item.filename===record.filename))next.push({id:'native:'+record.id,native:true,filename:record.filename,url:'',state:'complete',startTime:new Date(record.completedAt).toISOString()});}
 const status=saved['core.video:status'];if(['started','progress'].includes(status?.type))next.push({id:'native:active',native:true,filename:'동영상 처리 중',url:'',state:'in_progress',totalBytes:100,bytesReceived:status.percent||0,startTime:new Date().toISOString()});
 next.sort((a,b)=>Date.parse(b.startTime)-Date.parse(a.startTime));if(own!==sequence)return;const now=Date.now();for(const item of next){if(item.state!=='in_progress')continue;const old=samples.get(item.id);samples.set(item.id,{bytes:item.bytesReceived,time:now,speed:old&&now>old.time?Math.max(0,(item.bytesReceived-old.bytes)*1000/(now-old.time)):0});}items=next;render();}catch{report('다운로드 기록을 가져오지 못했어요.');}}
 async function showManager(hash){await chrome.tabs.create({url:chrome.runtime.getURL('downloads.html')+(hash||'')});}
 // '영상 받기': 보고 있는 웹페이지 주소와 탭 번호를 넣어 동영상 받기 창을 열어요(yt-dlp가 모르는 사이트는 그 탭에서 실제 영상 주소를 찾아요).
 async function openVideo(){
  const base=chrome.runtime.getURL('video-downloader.html');let target=base;
  try{
   const tabs=await chrome.tabs.query({url:['https://*/*','http://*/*']});
   const [focused]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
   tabs.sort((a,b)=>(b.lastAccessed||0)-(a.lastAccessed||0));
   const tab=tabs.find(t=>t.id===focused?.id)||tabs.find(t=>t.active)||tabs[0];
   if(tab?.url)target=base+'?url='+encodeURIComponent(tab.url)+'&tab='+tab.id;
  }catch{}
  const existing=(await chrome.tabs.query({url:base+'*'}).catch(()=>[])).find(t=>t.url===base||t.url?.startsWith(base+'?'));
  const status=(await chrome.storage.local.get('core.video:status').catch(()=>({})))['core.video:status'];
  const busy=['started','progress'].includes(status?.type);
  if(existing?.id){await chrome.tabs.update(existing.id,{active:true,...(busy?{}:{url:target})});if(typeof existing.windowId==='number')await chrome.windows.update(existing.windowId,{focused:true}).catch(()=>{});}
  else await chrome.tabs.create({url:target});
 }
 $('manager').onclick=()=>void showManager('');$('settings').onclick=()=>void showManager('#settings');$('video').onclick=()=>void openVideo();
 $('openFolder').onclick=()=>{try{chrome.downloads.showDefaultFolder();}catch{report('다운로드 폴더를 열지 못했어요.');}};$('searchToggle').onclick=()=>{const wrap=$('searchWrap');wrap.hidden=!wrap.hidden;if(!wrap.hidden)$('search').focus();};$('search').oninput=()=>{limit=100;render();};$('more').onclick=()=>{limit+=100;render();};
 $('clear').onclick=async()=>{if(!confirm('끝났거나 중단된 다운로드 기록을 정리할까요? 저장된 파일은 삭제하지 않아요.'))return;const failed=new Map();try{await chrome.downloads.erase({state:'complete'});}catch(e){failed.set('complete',String(e?.message||e));}
  /* 이어받기가 가능한 중단 기록은 크롬이 지우지 않아서, 먼저 취소해 끝난 기록으로 만든 뒤 지워요. 한 줄이 실패해도 나머지는 계속 지워요. */
  for(const item of await chrome.downloads.search({state:'interrupted'}).catch(()=>[])){try{if(item.canResume)await chrome.downloads.cancel(item.id).catch(()=>{});await chrome.downloads.erase({id:item.id});}catch(e){failed.set(item.id,String(e?.message||e));}}
  await chrome.storage.local.set({'core.video:history':[]}).catch(()=>{});
  const left=(await chrome.downloads.search({}).catch(()=>[])).filter(item=>item.state!=='in_progress');await refresh();if(left.length)await leftNotice(left,failed);};
 // 정리한 뒤에도 남은 기록: 크롬 다운로드 화면으로 안내하고, 다음에 원인을 찾을 수 있게 상태를 이 PC에만 남겨요(주소는 사이트 이름만).
 async function leftNotice(left,failed){
  const facts=left.slice(0,20).map(item=>({id:item.id,state:item.state,error:item.error||'',danger:item.danger||'',canResume:!!item.canResume,exists:item.exists,paused:!!item.paused,incognito:!!item.incognito,byExtension:item.byExtensionId?'yes':'',mime:item.mime||'',host:host(item.finalUrl||item.url),fail:failed.get(item.id)||failed.get('complete')||''}));
  await chrome.storage.local.set({'core.downloads:clearLeft':{at:Date.now(),items:facts}}).catch(()=>{});console.warn('[BongExtend] 정리 후 남은 다운로드 기록',facts);
  const notice=$('notice'),text=document.createElement('span'),open=document.createElement('button');
  text.textContent=`${left.length}개는 지우지 못했어요. 크롬 다운로드 화면에서 X를 눌러 지울 수 있어요. `;text.title=facts.map(f=>`${f.host}: ${f.state}${f.error?' · '+f.error:''}${f.danger&&f.danger!=='safe'?' · '+f.danger:''}${f.canResume?' · 이어받기 가능':''}${f.fail?' · '+f.fail:''}`).join('\n');
  open.type='button';open.textContent='크롬 다운로드 열기';open.onclick=()=>void chrome.tabs.create({url:'chrome://downloads'});notice.replaceChildren(text,open);}
 chrome.downloads.onChanged.addListener(()=>{clearTimeout(timer);timer=setTimeout(()=>void refresh(),200);});chrome.downloads.onCreated.addListener(()=>void refresh());chrome.downloads.onErased.addListener(()=>void refresh());
 chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&(changes['core.video:history']||changes['core.video:status']))void refresh();});
 setInterval(()=>{if(!document.hidden&&items.some(item=>item.state==='in_progress'&&!item.paused))void refresh();},1000);void refresh();
})();
