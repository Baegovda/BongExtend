// Disposable Chrome profile and fake Naver mail responses. No real account is accessed.
const {makeTempDir}=require('./temp-dir.cjs');
const {chromium}=require('playwright');const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const folder=makeTempDir('be-naver-mail-'),extension=path.join(folder,'extension');
 fs.cpSync(process.env.MAIL_EXTENSION_SOURCE||'.output/chrome-mv3',extension,{recursive:true});const mp=path.join(extension,'manifest.json'),manifest=JSON.parse(fs.readFileSync(mp));
 manifest.host_permissions.push('https://mail.naver.com/*');fs.writeFileSync(mp,JSON.stringify(manifest));
 const context=await chromium.launchPersistentContext(path.join(folder,'profile'),{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,viewport:{width:780,height:590},ignoreDefaultArgs:['--disable-extensions'],args:['--enable-unsafe-extension-debugging']});
 try{
  const cdp=await context.browser().newBrowserCDPSession();const {id}=await cdp.send('Extensions.loadUnpacked',{path:extension});
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>{
   globalThis.__notifications=[];chrome.notifications.create=async(id,options)=>{__notifications.push({id,options});return id;};const original=fetch;globalThis.__mailRequests=[];globalThis.__mailFixture={mailData:[{mailSN:123,subject:'시험 메일 · 네이버 연결 확인',fromName:'BongExtend 시험',preview:'개인 계정과 무관한 시험 메일이에요.',receivedTime:1794150000},{mailSN:124,subject:'<img src=x onerror=alert(1)>',fromName:'HTML 안전 표시 시험'}],totalCount:2};
   globalThis.fetch=(url,options)=>{if(String(url).startsWith('https://mail.naver.com/')){__mailRequests.push({url:String(url),body:String(options?.body)});return Promise.resolve(new Response(JSON.stringify(__mailFixture),{headers:{'content-type':'application/json'}}));}return original(url,options);};
   await chrome.storage.local.set({'core.update:autoCheck':false,'core.popupTab':'gmail','core.mailProvider':'naver','core.modules':{gmail:true,chzzk:false,trans:false,dc:false,dark:false,fx:false,download:false}});
  });
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{if(!globalThis.chrome?.runtime?.sendMessage)return;globalThis.__fixtureCalls=[];const original=chrome.runtime.sendMessage.bind(chrome.runtime);chrome.runtime.sendMessage=(...args)=>{const result=original(...args);if(result?.then)result.then(response=>{__fixtureCalls.push({command:args[0]?.command,error:response?.error?.message,stack:response?.error?.stack});});return result;};});
  await context.route('https://mail.naver.com/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Synthetic Naver destination</title>'}));
  const reads=[];let readMode='ok';
  await context.route('https://mail.naver.com/json/read',async route=>{
   reads.push(route.request().postData());if(readMode==='slow')await new Promise(resolve=>setTimeout(resolve,350));
   await route.fulfill({contentType:'application/json',body:JSON.stringify(readMode==='error'?{Result:'FAIL'}:{mailInfo:{mailSN:125,subject:'앱 안의 네이버 메일',fromName:'네이버 시험 발신자',body:'<h2 style="color:#ab1234">본문 원색 유지</h2><p>앱 안에서 읽는 합성 메일이에요.</p><div style="height:900px">스크롤 대비 확인용 긴 본문</div><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO/aOt0AAAAASUVORK5CYII=" onerror="parent.__mailAttack=true"><script>parent.__mailAttack=true</script><iframe src="https://example.test"></iframe><a href="javascript:alert(1)">위험 링크</a>'}})}).catch(()=>{});
  });
  await page.goto(`chrome-extension://${id}/popup.html`);
  const frame=page.frameLocator('#checkerPlusMailFrame');
  await frame.locator('#bongextendNaverAccount').waitFor();
  await frame.locator('html[data-bong-mail-ready="true"]').waitFor();
  assert.equal(await page.locator('#providerGmail,#providerNaver').count(),0,'provider tabs have been removed');
  assert.equal(await frame.locator('dialog[open]').count(),0,'Naver-only use is not blocked by a Gmail login dialog');
  await frame.getByRole('button',{name:'계정 연결',exact:true}).click();await page.locator('#mailSettingsDialog').waitFor();
  await page.locator('#naverMailId').fill('fixture-user@naver.com');await page.locator('#naverMailConnect').click();
  await frame.locator('#naverMailList li').nth(1).waitFor();
  await page.waitForFunction(()=>!document.querySelector('#mailSettingsSave').disabled);
  await page.screenshot({path:path.join(folder,'unified-mail-settings.png'),animations:'disabled'});
  await page.locator('#mailSettingsClose').click();
  assert.equal(await frame.locator('#naverMailList img').count(),0);
  assert.equal(await page.locator('#checkerPlusMailFrame').isVisible(),true);
  assert.equal(await worker.evaluate(async()=>(await chrome.storage.local.get('core.naverMailUnread'))['core.naverMailUnread']),2);
  assert.equal(await worker.evaluate(()=>__notifications.length),0,'첫 연결은 과거 메일을 알리지 않는다');
  await worker.evaluate(async()=>{__mailFixture.mailData.unshift({mailSN:125,subject:'새로 도착한 시험 메일',fromName:'발신자 시험'});__mailFixture.totalCount=3;const s=await chrome.storage.local.get('core.naverMail');await chrome.storage.local.set({'core.naverMail':{...s['core.naverMail'],testRefresh:1}});});
  await frame.locator('#naverMailList li').nth(2).waitFor();
  assert.equal(await worker.evaluate(()=>__notifications.length),1);
  await page.waitForFunction(()=>document.querySelector('#mailBadge').textContent==='3');
  let inbox=page.frames().find(f=>f.url().includes('/checkerplus-popup.html'));
  assert.deepEqual(await inbox.evaluate(()=>__fixtureCalls.filter(call=>call.command==='accountAction')),[]);
  await inbox.evaluate(()=>{
    const account=document.createElement('section');account.className='account';account.id='fixtureGmail';account._account={email:'fixture@gmail.com'};
    account.innerHTML='<div class="accountHeader"><div class="accountTitleArea"><div class="accountTitle">fixture@gmail.com</div><div class="unreadCount">1</div></div></div><div class="mail"><div class="sender">Gmail 시험 발신자</div><div class="subject">Gmail과 네이버가 함께 보이는 시험 메일</div></div>';
    document.getElementById('inbox').append(account);
  });
  await frame.locator('#fixtureGmail').waitFor();
  await frame.locator('#bongextendGmailEmpty').waitFor({state:'hidden'});
  const together=await inbox.evaluate(()=>{const a=document.getElementById('fixtureGmail'),b=document.getElementById('bongextendNaverAccount');return {shared:a.parentElement===b.parentElement,order:Boolean(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING),naverIsGmail:b.matches('.account')};});
  // 최근에 메일이 온 계정이 맨 위예요: 지금은 네이버 메일이 더 최근이라 네이버가 위, Gmail에 더 새 메일이 오면 Gmail이 위로 가요.
  assert.deepEqual(together,{shared:true,order:false,naverIsGmail:false});
  await inbox.evaluate(()=>{const a=document.getElementById('fixtureGmail');a._account.getMails=()=>[{issued:new Date(Date.now()+3600000)}];a.querySelector('.mail').append(document.createElement('span'));});
  await inbox.waitForFunction(()=>document.getElementById('inbox').querySelector('.be-naver-account,.account').id==='fixtureGmail');
  // 아래 순서 시험은 메일 시각이 같을 때(직접 정한 순서) 이야기라서 두 계정의 최근 메일 시각을 없애요.
  await inbox.evaluate(()=>{document.getElementById('fixtureGmail')._account.getMails=()=>[];document.getElementById('bongextendNaverAccount').dataset.latestMail='0';});
  // 왼쪽 계정 아이콘 줄에도 네이버 메일 아이콘과 미읽음 숫자가 보여서, 툴바 숫자(Gmail + 네이버)와 합이 맞아요.
  await inbox.evaluate(()=>{const rail=document.getElementById('accountAvatars');const avatar=document.createElement('div');avatar.className='accountAvatar';avatar.id='fixtureGmailAvatar';avatar._account={email:'fixture@gmail.com'};avatar.innerHTML='<img class="accountPhoto"><div class="accountAvatarUnreadCount">1</div>';rail.append(avatar);});
  await inbox.waitForFunction(()=>{const n=document.getElementById('bongextendNaverAvatar');return n&&n.previousElementSibling?.id==='fixtureGmailAvatar';});
  const naverAvatar=await inbox.evaluate(()=>{const n=document.getElementById('bongextendNaverAvatar');return {count:n.querySelector('.accountAvatarUnreadCount').textContent,shown:!n.querySelector('.accountAvatarUnreadCount').hidden,isGmail:n.matches('.accountAvatar'),label:n.getAttribute('aria-label')};});
  assert.deepEqual(naverAvatar,{count:'3',shown:true,isGmail:false,label:'fixture-user@naver.com · 미읽음 3통'});
  await inbox.evaluate(()=>document.getElementById('accountAvatars').classList.add('visible'));await page.waitForTimeout(300);await page.screenshot({path:path.join(folder,'naver-avatar-rail.png'),animations:'disabled'});
  // 메일 엔진이 아이콘 줄을 비우고 다시 그려도 다시 들어와요.
  await inbox.evaluate(()=>{for(const el of [...document.getElementById('accountAvatars').children])el.remove();});
  await inbox.waitForFunction(()=>Boolean(document.getElementById('bongextendNaverAvatar')));
  await frame.locator('#bongextendNaverAccount .be-account-order button').first().click();
  await page.waitForFunction(async()=>JSON.stringify((await chrome.storage.local.get('core.mailAccountOrder'))['core.mailAccountOrder'])===JSON.stringify(['naver:fixture-user@naver.com','gmail:fixture@gmail.com']));
  await inbox.waitForFunction(()=>document.getElementById('inbox').querySelector('.be-naver-account,.account').id==='bongextendNaverAccount');
  // Actual pointer gestures reach the real parent storage adapter, not the fixture protocol.
  const dragAccount=async(source,target)=>{const from=await frame.locator(source+' .be-account-grip').boundingBox(),to=await frame.locator(target+' .accountHeader,'+target+' .be-naver-header').boundingBox();assert.ok(from&&to);await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down();await page.mouse.move(to.x+40,to.y+2,{steps:8});await page.mouse.up();await page.waitForTimeout(400);};
  await frame.locator('#fixtureGmail .be-account-grip').waitFor();await dragAccount('#fixtureGmail','#bongextendNaverAccount');
  await page.waitForFunction(async()=>(await chrome.storage.local.get('core.mailAccountOrder'))['core.mailAccountOrder']?.[0]==='gmail:fixture@gmail.com');
  await dragAccount('#bongextendNaverAccount','#fixtureGmail');
  await page.waitForFunction(async()=>(await chrome.storage.local.get('core.mailAccountOrder'))['core.mailAccountOrder']?.[0]==='naver:fixture-user@naver.com');
  assert.equal(await inbox.evaluate(()=>document.getElementById('fixtureGmail')._account.email),'fixture@gmail.com');
  await inbox.evaluate(()=>{const old=document.getElementById('fixtureGmail'),fresh=old.cloneNode(true);fresh._account={email:'fixture@gmail.com',id:7};old.replaceWith(fresh);});
  await frame.locator('#bongextendNaverAccount .be-account-order button').last().press('Enter');
  await inbox.waitForFunction(()=>document.getElementById('inbox').querySelector('.be-naver-account,.account').id==='fixtureGmail');
  assert.equal(await inbox.evaluate(()=>document.getElementById('fixtureGmail')._account.id),7);
  assert.equal(await inbox.evaluate(()=>document.activeElement?.closest('.be-account-order')!==null),true);
  await worker.evaluate(()=>chrome.storage.local.set({'core.mailAccountOrder':['naver:fixture-user@naver.com','gmail:fixture@gmail.com']}));
  await inbox.waitForFunction(()=>document.getElementById('inbox').querySelector('.be-naver-account,.account').id==='bongextendNaverAccount');
  const logo=frame.locator('.be-naver-logo');assert.ok(await logo.evaluate(e=>e.complete&&e.naturalWidth>0));
  const lb=await logo.boundingBox(),email=await frame.locator('.be-naver-title strong').boundingBox();assert.ok(lb.x+lb.width<=email.x);
  assert.equal(await frame.locator('.be-naver-title strong').textContent(),'fixture-user@naver.com');
  // 메일 새로고침 버튼: 계정 줄이 아니라 왼쪽 아이콘 줄 맨 위에 하나만 있고, 누르면 왼쪽 아래 새로고침 버튼과 같은 일을 해요. 순서가 바뀌어도 그대로예요.
  assert.equal(await frame.locator('.be-mail-refresh').count(),1);
  assert.equal(await frame.locator('#inbox .be-mail-refresh').count(),0);
  assert.equal(await inbox.evaluate(()=>document.getElementById('accountAvatars').firstElementChild.classList.contains('be-mail-refresh')),true);
  await page.evaluate(()=>{window.__refreshClicks=0;document.getElementById('mailRefreshNow').addEventListener('click',()=>window.__refreshClicks++);});
  await frame.locator('.be-mail-refresh').click();
  assert.equal(await page.evaluate(()=>window.__refreshClicks),1);
  await worker.evaluate(()=>chrome.storage.local.set({'core.mailAccountOrder':['gmail:fixture@gmail.com','naver:fixture-user@naver.com']}));
  await inbox.waitForFunction(()=>document.getElementById('accountAvatars').firstElementChild.classList.contains('be-mail-refresh')&&document.querySelectorAll('.be-mail-refresh').length===1);
  await worker.evaluate(()=>chrome.storage.local.set({'core.mailAccountOrder':['naver:fixture-user@naver.com','gmail:fixture@gmail.com']}));
  // 안 쓰는 "+" 새 메일 버튼은 보이지 않아요.
  assert.equal(await inbox.evaluate(()=>{const c=document.getElementById('composeArea');return !c||getComputedStyle(c).display==='none';}),true);
  assert.equal(await frame.locator('.be-naver-actions j-button[icon]').count(),3);
  assert.equal(await frame.locator('.be-naver-actions j-button[icon="drafts"]').count(),1,'Naver has a mark-all-read button like Gmail');
  assert.ok((await frame.locator('.be-naver-actions').textContent()).trim()==='','Naver actions stay icon-only');
  const accountGeometry=await inbox.evaluate(()=>{const n=document.querySelector('.be-naver-header'),g=document.querySelector('#fixtureGmail .accountHeader');return {nh:n.getBoundingClientRect().height,gh:g.getBoundingClientRect().height,nw:n.querySelector('.be-account-order button').getBoundingClientRect().width,gw:g.querySelector('.be-account-order button').getBoundingClientRect().width};});
  assert.ok(Math.abs(accountGeometry.nh-accountGeometry.gh)<=1,JSON.stringify(accountGeometry));assert.ok(Math.abs(accountGeometry.nw-accountGeometry.gw)<=1,JSON.stringify(accountGeometry));
  assert.deepEqual(await inbox.evaluate(()=>__fixtureCalls.filter(call=>call.command==='accountAction')),[],'order buttons must not trigger native Gmail account actions');
  await page.screenshot({path:path.join(folder,'unified-mail-light.png'),animations:'disabled'});
  if(!process.argv.includes('--header-only')){
   // 모두 읽음: 안 읽은 메일을 하나씩 열어(/json/read) 읽음으로 바꾸고, 다시 확인하면 목록이 비어요. 버튼도 사라져요.
   const saved=await worker.evaluate(()=>{globalThis.__savedFixture=JSON.parse(JSON.stringify(__mailFixture));globalThis.__readMarks=[];const prev=globalThis.fetch;globalThis.__prevFetch=prev;
    globalThis.fetch=(url,options)=>{if(String(url)==='https://mail.naver.com/json/read'){const sn=Number(new URLSearchParams(String(options?.body)).get('mailSN'));__readMarks.push(sn);__mailFixture.mailData=__mailFixture.mailData.filter(m=>m.mailSN!==sn);__mailFixture.totalCount=__mailFixture.mailData.length;return Promise.resolve(new Response('{}',{headers:{'content-type':'application/json'}}));}return prev(url,options);};return __mailFixture.mailData.length;});
   await frame.locator('.be-naver-actions j-button[icon="drafts"]').click();
   await inbox.waitForFunction(()=>!document.querySelector('#naverMailList li')&&!document.querySelector('.be-naver-actions j-button[icon="drafts"]'),null,{timeout:20000});
   assert.equal((await worker.evaluate(()=>__readMarks)).length,saved);
   assert.equal(await worker.evaluate(async()=>(await chrome.storage.local.get('core.naverMailUnread'))['core.naverMailUnread']),0);
   await worker.evaluate(async()=>{globalThis.fetch=__prevFetch;Object.assign(__mailFixture,__savedFixture);const s=await chrome.storage.local.get('core.naverMail');await chrome.storage.local.set({'core.naverMail':{...s['core.naverMail'],testRefresh:2}});});
   await frame.locator('#naverMailList li').nth(2).waitFor();
  }
  await page.emulateMedia({colorScheme:'dark'});
  assert.equal(await inbox.evaluate(()=>getComputedStyle(document.documentElement).backgroundColor),'rgb(11, 13, 18)','dark mail canvas keeps an opaque BongHub base (#0B0D12) below its glass');
  await page.screenshot({path:path.join(folder,'naver-mail-dark.png'),animations:'disabled'});
  for(const width of [480,360]){
   await frame.locator('.be-naver-header').evaluate((header,width)=>header.style.maxWidth=width+'px',width);
   const fit=await frame.locator('.be-naver-header').evaluate(header=>{const rect=header.getBoundingClientRect();return [...header.children].every(child=>child.getBoundingClientRect().right<=rect.right+1);});if(!fit)console.log(await frame.locator('.be-naver-header').evaluate(h=>JSON.stringify({w:h.getBoundingClientRect().width,c:[...h.children].map(c=>[c.className,Math.round(c.getBoundingClientRect().width),Math.round(c.getBoundingClientRect().right)])})));assert.ok(fit,'all Naver header actions fit '+width+'px');
   await frame.locator('.be-naver-header').screenshot({path:path.join(folder,'naver-header-'+width+'.png')});
  }
  await frame.locator('.be-naver-header').evaluate(header=>header.style.removeProperty('max-width'));
  if(process.argv.includes('--header-only')){console.log('PASS unified account icon actions, equal header/order dimensions, native IDs, drag persistence, 360/480px fit');return;}
  // A timestamp-only poll must preserve the exact row and its keyboard focus.
  await frame.locator('#naverMailList button').first().focus();
  await inbox.evaluate(()=>{window.__naverFirst=document.querySelector('#naverMailList button');});
  await worker.evaluate(async()=>{const s=await chrome.storage.session.get('naver.mail.state');await chrome.storage.session.set({'naver.mail.state':{...s['naver.mail.state'],checkedAt:Date.now()+1000}});});
  await page.waitForTimeout(100);assert.equal(await inbox.evaluate(()=>document.querySelector('#naverMailList button')===window.__naverFirst&&document.activeElement===window.__naverFirst),true);
  // Reading stays inside the app, with an isolated body and an explicit original-site action.
  await page.evaluate(()=>{window.__naverOpens=[];const create=chrome.tabs.create.bind(chrome.tabs);chrome.tabs.create=async options=>{__naverOpens.push(options);return {id:999,...options};};});
  await frame.locator('#naverMailList button').first().click();
  const reader=frame.locator('#beNaverReader');await reader.waitFor({state:'visible'});
  const body=frame.frameLocator('#beNaverBody');await body.locator('h2').waitFor();
  assert.equal(await page.evaluate(()=>window.__naverOpens.length),0);assert.equal(reads.length,1);assert.match(reads[0],/mailSN=125/);
  assert.equal(await body.locator('h2').evaluate(e=>getComputedStyle(e).color),'rgb(171, 18, 52)');
  assert.equal(await body.locator('img').evaluate(e=>e.complete&&e.naturalWidth>0),true,'sender raster image still decodes');
  assert.equal(await body.locator('body').evaluate(e=>getComputedStyle(e).zoom),'0.8');
  assert.equal(await body.locator('script,iframe,[onerror],a[href^="javascript:"]').count(),0);
  assert.equal(await inbox.evaluate(()=>Boolean(window.__mailAttack)),false);
  assert.equal(await frame.locator('#beNaverBody').getAttribute('sandbox'),'allow-same-origin allow-popups allow-popups-to-escape-sandbox');
  await page.screenshot({path:path.join(folder,'naver-reader-dark.png'),animations:'disabled'});
  await worker.evaluate(async()=>{const stored=await chrome.storage.local.get('core.modules');await chrome.storage.local.set({'core.modules':{...stored['core.modules'],dark:true}});});
  await page.waitForFunction(()=>{const doc=document.querySelector('#checkerPlusMailFrame').contentDocument.querySelector('#beNaverBody').contentDocument;return getComputedStyle(doc.documentElement).backgroundColor!=='rgb(255, 255, 255)';});
  assert.equal(await body.locator('html').evaluate(e=>getComputedStyle(e).colorScheme),'dark');
  assert.notEqual(await body.locator('html').evaluate(e=>getComputedStyle(e).scrollbarColor),'auto');
  assert.equal(await frame.locator('#beNaverBody').getAttribute('data-be-mail-theme'),'dark');
  assert.notEqual(await body.locator('html').evaluate(e=>getComputedStyle(e).scrollbarColor),'auto');
  assert.notEqual(await frame.locator('#beNaverBody').evaluate(e=>getComputedStyle(e).borderTopColor),'rgb(255, 255, 255)');
  await page.screenshot({path:path.join(folder,'naver-reader-body-dark.png'),animations:'disabled'});
  if(process.argv.includes('--reader-only')){console.log('PASS focused Naver dark scrollbar/border');return;}
  await page.screenshot({path:path.join(folder,'naver-reader-body-dark.png'),animations:'disabled'});
  await page.evaluate(()=>{window.__wheelTrace=[];const doc=document.querySelector('#checkerPlusMailFrame').contentDocument.querySelector('#beNaverBody').contentDocument;doc.addEventListener('wheel',event=>window.__wheelTrace.push({delta:event.deltaY,ctrl:event.ctrlKey,prevented:event.defaultPrevented}),{passive:false});});
  const bodyBox=await frame.locator('#beNaverBody').boundingBox();await page.mouse.move(bodyBox.x+80,bodyBox.y+60);await page.keyboard.down('Control');await page.mouse.wheel(0,-120);await page.keyboard.up('Control');
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('#checkerPlusMailFrame').contentDocument.querySelector('#beNaverBody').contentDocument.body).zoom==='0.9',null,{timeout:5000}).catch(async error=>{console.log('wheel diagnostic',await page.evaluate(()=>({trace:window.__wheelTrace,zoom:document.querySelector('#checkerPlusMailFrame').contentDocument.querySelector('#beNaverBody').contentDocument.body.style.zoom,helper:typeof document.querySelector('#checkerPlusMailFrame').contentWindow.BongExtendReaderZoom?.bind})));throw error;});
  await reader.locator('.be-mail-body-theme').selectOption('original');
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('#checkerPlusMailFrame').contentDocument.querySelector('#beNaverBody').contentDocument.documentElement).backgroundColor==='rgb(255, 255, 255)');
  assert.equal(await body.locator('html').evaluate(e=>getComputedStyle(e).colorScheme),'light');
  assert.equal(await frame.locator('#beNaverBody').getAttribute('data-be-mail-theme'),'original');
  assert.equal(await body.locator('h2').evaluate(e=>getComputedStyle(e).color),'rgb(171, 18, 52)');
  await reader.getByRole('button',{name:/Ctrl.+휠/}).click();assert.equal(await body.locator('body').evaluate(e=>getComputedStyle(e).zoom),'1');assert.equal(reads.length,1);
  await reader.getByRole('button',{name:'네이버에서 열기'}).click();assert.equal(await page.evaluate(()=>window.__naverOpens[0]?.url),'https://mail.naver.com/v2/read/0/125');
  const popupUrl=page.url(),input=await context.newCDPSession(page),backBox=await frame.locator('#beNaverBody').boundingBox();
  await input.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'back',buttons:8,x:backBox.x+30,y:backBox.y+30});await input.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'back',buttons:0,x:backBox.x+30,y:backBox.y+30});
  await reader.waitFor({state:'hidden'});assert.equal(page.url(),popupUrl,'mouse back stays in popup');
  await frame.locator('#naverMailList button').first().click();await body.locator('h2').waitFor();await page.evaluate(()=>history.back());await reader.waitFor({state:'hidden'});assert.equal(page.url(),popupUrl,'history back stays in popup');
  await frame.locator('#naverMailList button').first().click();await body.locator('h2').waitFor();
  await reader.getByRole('button',{name:'← 메일함'}).click();await reader.waitFor({state:'hidden'});assert.equal(await inbox.evaluate(()=>document.activeElement===window.__naverFirst),true);
  readMode='error';await frame.locator('#naverMailList button').first().click();await reader.getByRole('button',{name:'다시 시도'}).waitFor({state:'visible'});
  readMode='ok';await reader.getByRole('button',{name:'다시 시도'}).click();await body.locator('h2').waitFor();
  await page.emulateMedia({colorScheme:'light'});await page.screenshot({path:path.join(folder,'naver-reader-light.png'),animations:'disabled'});
  await reader.getByRole('button',{name:'← 메일함'}).press('Escape');await reader.waitFor({state:'hidden'});
  readMode='slow';await frame.locator('#naverMailList button').first().click();await reader.getByRole('button',{name:'← 메일함'}).click();await page.waitForTimeout(500);assert.equal(await reader.isVisible(),false);
  readMode='ok';
  await worker.evaluate(()=>chrome.storage.local.set({'core.popupSize':{width:520,height:590}}));
  const compact=await context.newPage();await compact.setViewportSize({width:520,height:590});await compact.goto(`chrome-extension://${id}/popup.html`);
  const compactMail=compact.frameLocator('#checkerPlusMailFrame');await compactMail.locator('#naverMailList button').first().click();await compactMail.frameLocator('#beNaverBody').locator('h2').waitFor();
  assert.equal(await compactMail.locator('#beNaverReader').evaluate(e=>Math.round(e.getBoundingClientRect().width)===innerWidth),true,'reader fills its actual mail frame at 520px shell width');
  assert.equal(await compactMail.locator('#beNaverReader').evaluate(e=>[...e.querySelectorAll('button,iframe')].every(el=>el.getBoundingClientRect().right<=innerWidth+1)),true);
  await compact.emulateMedia({colorScheme:'dark'});await compact.screenshot({path:path.join(folder,'naver-reader-520-dark.png'),animations:'disabled'});await compact.close();
  // 네이버 메일 알림을 누르면 popup.html?tab=gmail&naverMail=번호 로 열리고, 그 메일이 앱 안에서 바로 펼쳐져요.
  const fromNotice=await context.newPage();await fromNotice.goto(`chrome-extension://${id}/popup.html?tab=gmail&naverMail=125`);
  const noticeMail=fromNotice.frameLocator('#checkerPlusMailFrame');await noticeMail.locator('#beNaverReader').waitFor({state:'visible',timeout:15000});
  await noticeMail.frameLocator('#beNaverBody').locator('h2').waitFor();assert.match(reads.at(-1),/mailSN=125/);await fromNotice.close();
  await page.reload();await frame.locator('#naverMailList li').nth(2).waitFor();
  inbox=page.frames().find(f=>f.url().includes('/checkerplus-popup.html'));
  await inbox.evaluate(()=>{const row=document.createElement('section');row.className='account';row.id='restoredGmail';row.setAttribute('email','fixture@gmail.com');row.innerHTML='<div class="accountHeader">Gmail</div>';document.getElementById('inbox').append(row);});
  await inbox.waitForFunction(()=>document.getElementById('inbox').querySelector('.be-naver-account,.account').id==='bongextendNaverAccount');
  await worker.evaluate(()=>chrome.storage.local.set({'core.modules':{gmail:false}}));
  await frame.locator('#naverMailList li').first().waitFor({state:'hidden'});
  await worker.evaluate(()=>chrome.storage.local.set({'core.modules':{gmail:true}}));
  await frame.locator('#naverMailList li').nth(2).waitFor();
  await worker.evaluate(()=>{globalThis.__mailFixture={Result:'FAIL'};});
  await page.locator('#mailSettingsOpen').click();
  await page.locator('#naverMailNotify').uncheck(); // configuration change resets throttling
  await page.waitForFunction(()=>document.querySelector('#naverMailStatus').textContent.includes('로그인한 뒤'));
  await page.locator('#naverMailDisconnect').click();await page.waitForFunction(()=>document.querySelector('#naverMailId').value==='');
  assert.equal(await worker.evaluate(async()=>(await chrome.storage.session.get('naver.mail.state'))['naver.mail.state']),undefined);
  assert.equal(await worker.evaluate(async()=>(await chrome.storage.local.get('core.naverMailUnread'))['core.naverMailUnread']),0);
  const requests=await worker.evaluate(()=>globalThis.__mailRequests);assert.ok(requests.length>=2);assert.ok(requests.every(r=>r.url==='https://mail.naver.com/json/list'&&r.body.includes('isUnread=true')));
  // Checker Plus may report missing Google sessions in this deliberately logged-out fixture.
  assert.deepEqual(errors.filter(e=>/naver-mail|naverMail/.test(e)),[]);
  console.log('PASS fixture: connect/list, real account drag storage/reload, unified accounts/N logo, in-app scriptless Naver reader, colors/zoom/error/retry/close race, module off/on, expired login and disconnect');
 }finally{await context.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
