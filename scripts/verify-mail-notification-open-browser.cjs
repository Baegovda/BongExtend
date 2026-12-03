// 메일 알림을 누르면(BongExtendOpenMailTab) 아이콘 아래 BongExtend 창이 메일 탭 + 그 메일 주소로 열리는지, 원래 창 주소로 돌아오는지 확인해요.
// Playwright가 띄운 시험용 크롬(임시 프로필)만 써요. 사용자 크롬은 건드리지 않아요.
const {chromium}=require('playwright');const path=require('node:path'),assert=require('node:assert/strict');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:!process.env.HEADFUL,ignoreDefaultArgs:['--disable-extensions'],args:['--enable-unsafe-extension-debugging','--window-size=900,600']});
 try{
  const cdp=await browser.newBrowserCDPSession();
  const {id}=await cdp.send('Extensions.loadUnpacked',{path:path.resolve('.output/chrome-mv3')});
  let seq=0;const pending=new Map();
  cdp.on('Target.receivedMessageFromTarget',e=>{const m=JSON.parse(e.message);if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}});
  const targetOf=async match=>{for(let i=0;i<60;i++){const {targetInfos}=await cdp.send('Target.getTargets');const t=targetInfos.find(match);if(t)return t;await wait(250);}return null;};
  const sw=await targetOf(t=>t.type==='service_worker'&&t.url.includes(id));assert.ok(sw,'extension worker');
  const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:sw.targetId,flatten:false});
  const run=async expr=>{const mid=++seq;const done=new Promise(r=>pending.set(mid,r));await cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id:mid,method:'Runtime.evaluate',params:{expression:expr,awaitPromise:true,returnByValue:true}})});const m=await done;if(m.result?.exceptionDetails)throw new Error(JSON.stringify(m.result.exceptionDetails));return m.result?.result?.value;};
  await wait(2000);await run(`chrome.windows.create({url:'about:blank',focused:true,type:'normal'}).then(()=>1)`);await wait(800);
  for(const [target,expect] of [[{naverMail:'125'},'popup.html?tab=gmail&naverMail=125'],[{mail:'18c0abc'},'popup.html?tab=gmail&mail=18c0abc']]){
   const how=await run(`globalThis.BongExtendOpenMailTab(${JSON.stringify(target)})`);await wait(1500);
   const info=await run(`(async()=>({popups:(await chrome.runtime.getContexts({contextTypes:['POPUP']})).map(c=>c.documentUrl),windows:(await chrome.tabs.query({})).map(t=>t.url),popup:await chrome.action.getPopup({})}))()`);
   console.log(how,JSON.stringify(info));
   assert.ok([...info.popups,...info.windows].some(u=>String(u).includes(expect)),'mail tab opened with '+expect);
   assert.match(info.popup,/popup\.html$/,'normal popup restored');
   for(const t of (await cdp.send('Target.getTargets')).targetInfos)if(t.url.includes(expect))await cdp.send('Target.closeTarget',{targetId:t.targetId}).catch(()=>{});
   await wait(500);
  }
  console.log('PASS mail notification click opens the BongExtend mail tab (Gmail + Naver) and restores the popup');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
