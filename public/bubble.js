// 아이콘 아래 말풍선(다운로드 시작·새 메일). 배경이 저장해 둔 글을 보여 주고 잠깐 뒤 스스로 닫혀요.
// 다운로드 말풍선은 받는 중인 파일의 진행률(막대·퍼센트·속도·남은 시간)을 실시간으로 보여 줘요.
// 확장 창 안에서 도는 화면 코드라 JavaScript로 써요(브라우저 안에서는 이것만 돼요).
const KEY='core.download:startBubble';
// 메일 말풍선은 4초, 받는 중인 다운로드는 최대 12초(마우스를 올리면 계속) 보여 주고, 다 받으면 2.5초 뒤 닫혀요.
const MAIL_MS=4000,DOWNLOAD_MS=12000,DONE_MS=2500,POLL_MS=500;
const TABS={download:'download',mail:'gmail'},HINTS={download:'눌러서 다운로더 열기',mail:'눌러서 메일 열기'};
const $=id=>document.getElementById(id);
const text=$('text'),bubble=$('bubble'),label=$('label'),progress=$('progress'),bar=$('bar'),percent=$('percent'),detail=$('detail');
let timer=0,hover=false,kind='download',ids=[],poll=0,doneTimer=0,lastSample=null,speed=0;

const size=n=>!Number.isFinite(n)||n<=0?'':n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KB`:n<1073741824?`${(n/1048576).toFixed(1)} MB`:`${(n/1073741824).toFixed(2)} GB`;
const left=s=>!Number.isFinite(s)||s<=0?'':s<60?`${Math.ceil(s)}초`:s<3600?`${Math.floor(s/60)}분 ${Math.round(s%60)}초`:`${Math.floor(s/3600)}시간 ${Math.round(s%3600/60)}분`;
const baseName=item=>String(item?.filename||'').replace(/\\/g,'/').split('/').pop();

const close=()=>{if(!hover)window.close();};
const later=ms=>{clearTimeout(timer);timer=setTimeout(close,ms);};

function draw(items){
  if(!items.length)return;
  const received=items.reduce((sum,item)=>sum+Math.max(0,item.bytesReceived||0),0);
  const totals=items.map(item=>item.totalBytes>0?item.totalBytes:(item.fileSize>0?item.fileSize:0));
  const known=totals.every(total=>total>0);
  const total=totals.reduce((a,b)=>a+b,0);
  const running=items.filter(item=>item.state==='in_progress');
  const failed=items.filter(item=>item.state==='interrupted');
  const done=!running.length&&!failed.length;
  // 속도: 최근 두 번 잰 받은 양의 차이로 계산하고 부드럽게 이어요.
  const now=Date.now();
  if(lastSample&&now>lastSample.at){const s=(received-lastSample.bytes)*1000/(now-lastSample.at);if(s>=0)speed=speed?speed*0.6+s*0.4:s;}
  lastSample={at:now,bytes:received};
  const last=items[items.length-1];
  const name=baseName(last);
  if(name)text.textContent=items.length>1?`${name} 외 ${items.length-1}개`:name;
  progress.hidden=false;
  const pct=known&&total?Math.min(100,Math.floor(received*100/total)):null;
  progress.classList.toggle('unknown',!done&&pct==null);
  bar.style.width=done?'100%':pct==null?'':`${pct}%`;
  if(failed.length&&!running.length){
    document.body.dataset.state='failed';label.textContent='다운로드가 멈췄어요';percent.textContent='';detail.textContent='눌러서 다운로더에서 확인하기';
  }else if(done){
    document.body.dataset.state='done';label.textContent='다운로드 완료!';percent.textContent='100%';detail.textContent=size(total||received);
  }else{
    document.body.dataset.state='running';
    const paused=running.every(item=>item.paused);
    label.textContent=paused?'잠깐 멈춤':'받는 중';
    percent.textContent=pct==null?size(received):`${pct}%`;
    const parts=[known?`${size(received)} / ${size(total)}`:''];
    if(!paused&&speed>0){parts.push(`${size(speed)}/s`);if(known)parts.push(`${left((total-received)/speed)} 남음`);}
    detail.textContent=parts.filter(Boolean).join(' · ');
  }
  if(done||failed.length&&!running.length){
    clearInterval(poll);poll=0;
    if(!doneTimer){doneTimer=1;later(DONE_MS);}
  }
}

async function tick(){
  if(!ids.length||!chrome.downloads?.search)return;
  try{
    const found=await Promise.all(ids.map(id=>chrome.downloads.search({id}).then(list=>list[0]).catch(()=>null)));
    draw(found.filter(Boolean));
  }catch{/* 진행률을 못 읽으면 글만 보여 줘요. */}
}

function paint(value){
  if(!value?.text){later(MAIL_MS);return;}
  kind=TABS[value.kind]?value.kind:'download';
  document.body.dataset.kind=kind;
  bubble.title=value.text+'\n'+HINTS[kind];
  if(kind==='mail'){
    label.textContent='새 메일';text.textContent=value.text.replace(/^새 메일( \d+통)?:\s*/,'');progress.hidden=true;later(MAIL_MS);return;
  }
  label.textContent='다운로드 시작';
  text.textContent=value.text.replace(/ 다운로드가 시작!$/,'');
  const next=Array.isArray(value.ids)?value.ids.filter(Number.isInteger):[];
  if(next.join()!==ids.join()){ids=next;lastSample=null;speed=0;doneTimer=0;}
  later(DOWNLOAD_MS);
  if(ids.length){void tick();if(!poll)poll=setInterval(tick,POLL_MS);}
}

chrome.storage.session.get(KEY).then(v=>paint(v[KEY])).catch(()=>later(MAIL_MS));
chrome.storage.session.onChanged.addListener(changes=>{if(changes[KEY]?.newValue)paint(changes[KEY].newValue);});
bubble.addEventListener('mouseenter',()=>{hover=true;clearTimeout(timer);});
bubble.addEventListener('mouseleave',()=>{hover=false;later(document.body.dataset.state==='running'?4000:1500);});
// 누르면 같은 창에서 BongExtend를 열어요: 다운로드 말풍선 → 다운로더 탭, 메일 말풍선 → 메일 탭.
bubble.addEventListener('click',()=>{clearTimeout(timer);clearInterval(poll);location.href='popup.html?tab='+TABS[kind];});
