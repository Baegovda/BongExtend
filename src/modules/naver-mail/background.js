import {CONFIG_KEY,STATE_KEY,UNREAD_KEY,naverId,fetchNaverInbox,mailUrl,markAllNaverRead} from './client.js';
import {paintToolbarBadge} from '../toolbar-badge.js';
const ALARM='naver-mail-check';
export function startNaverMail() {
 let busy=null, generation=0, nextAt=0;
 const check=()=>{
  if(busy)return busy;
  const current=generation;
  busy=(async()=>{
   const stored=await chrome.storage.local.get([CONFIG_KEY,'core.modules']);
   const config=stored[CONFIG_KEY];
   const permitted=await chrome.permissions.contains({origins:['https://mail.naver.com/*']});
   if(!config?.enabled || !naverId(config.id) || stored['core.modules']?.gmail===false || !permitted){
    await chrome.storage.session.remove(STATE_KEY);await chrome.storage.local.set({[UNREAD_KEY]:0});await paintToolbarBadge();return;
   }
   if(Date.now()<nextAt)return;
   nextAt=Date.now()+30000;
   try{
    const previous=(await chrome.storage.session.get(STATE_KEY))[STATE_KEY];
    const inbox=await fetchNaverInbox(config.id);
    if(current!==generation)return;
    const state={...inbox,id:config.id,checkedAt:Date.now(),error:''};
    const seen=new Set(previous?.id===config.id?(previous.messages||[]).map(m=>m.id):[]);
    await chrome.storage.session.set({[STATE_KEY]:state});await chrome.storage.local.set({[UNREAD_KEY]:inbox.unread});
    if(previous?.id===config.id && !previous.error && config.notify!==false){
     for(const m of inbox.messages.filter(m=>!seen.has(m.id)).slice(0,3)){
      // 제목 줄은 "보낸 사람: 제목", 본문 줄은 메일 미리보기, 아래 작은 줄은 받은 계정이에요.
      await chrome.notifications.create('naver-mail-'+m.id,{type:'basic',iconUrl:chrome.runtime.getURL('icons/128.png'),title:`${m.sender||'네이버 메일'}: ${m.subject}`.slice(0,200),message:String(m.snippet||'').replace(/\s+/g,' ').trim().slice(0,300)||m.subject,contextMessage:`${config.id}@naver.com`});
     }
    }
   }catch(error){
    if(current!==generation)return;
    nextAt=Date.now()+Math.max(60000,error.retryAfter||0);
    // 인증 오류 때 옛 계정의 메일을 계속 노출하지 않아요.
    await chrome.storage.session.set({[STATE_KEY]:{id:config.id,messages:[],unread:0,error:error.message,checkedAt:Date.now()}});
    await chrome.storage.local.set({[UNREAD_KEY]:0});
   }
   await paintToolbarBadge();
  })().catch(()=>{}).finally(()=>{busy=null;});return busy;
 };
 chrome.runtime.onConnect.addListener(port=>{
  if(port.name!=='bongextend-naver-mail' || port.sender?.id!==chrome.runtime.id || !port.sender?.url?.startsWith(chrome.runtime.getURL('/')))return;
  port.onMessage.addListener(message=>{
   if(message?.markAllRead){
    // 모두 읽음: 안 읽은 메일을 읽음으로 바꾼 뒤 바로 다시 확인해요.
    void (async()=>{
     let result={marked:0,failed:0,error:''};
     try{const config=(await chrome.storage.local.get(CONFIG_KEY))[CONFIG_KEY];if(config?.enabled&&naverId(config.id))result={...await markAllNaverRead(config.id),error:''};}
     catch(error){result.error=String(error?.message||'네이버 메일 연결을 확인해 주세요.');}
     await busy;nextAt=0;await check();
     try{port.postMessage({ok:true,...result});}catch{}
    })();
    return;
   }
   void check().then(()=>{try{port.postMessage({ok:true});}catch{}});
  });
 });
 const changed=()=>{generation++;nextAt=0;const pending=busy;void Promise.resolve(pending).then(check);};
 chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&(changes[CONFIG_KEY]||changes['core.modules']))changed();});
 chrome.permissions.onRemoved.addListener(changed);
 chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name===ALARM)void check();});
 chrome.notifications.onClicked.addListener(id=>{if(!/^naver-mail-\d+$/.test(id))return;const sn=id.slice(11);void chrome.notifications.clear(id);
  // BongExtend 메일 탭에서 그 메일을 열어요. 못 열면 네이버 메일 웹으로 열어요.
  const open=globalThis.BongExtendOpenMailTab;
  void (open?open({naverMail:sn}):Promise.reject()).catch(()=>chrome.tabs.create({url:mailUrl(sn)}));});
 void chrome.alarms.create(ALARM,{periodInMinutes:0.5});void check();
}
