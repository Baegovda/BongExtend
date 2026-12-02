// Disposable Chrome, synthetic mail objects; never marks a real mailbox message.
const {makeTempDir}=require('./temp-dir.cjs');
const {chromium}=require('playwright'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const folder=makeTempDir('be-otp-paste-'),extension=path.join(folder,'extension');fs.cpSync('.output/chrome-mv3',extension,{recursive:true});
 const mp=path.join(extension,'manifest.json'),m=JSON.parse(fs.readFileSync(mp));m.host_permissions.push('https://*.bongextend.example.com/*');fs.writeFileSync(mp,JSON.stringify(m));
 const context=await chromium.launchPersistentContext(path.join(folder,'profile'),{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,ignoreDefaultArgs:['--disable-extensions'],args:['--enable-unsafe-extension-debugging'],viewport:{width:1000,height:700}});context.setDefaultTimeout(12000);
 try{
  await(await context.browser().newBrowserCDPSession()).send('Extensions.loadUnpacked',{path:extension});const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(()=>chrome.storage.local.set({'core.update:autoCheck':false,'core.mailOtpEnabled':true,'core.mailOtpSeen':[],'core.modules':{gmail:true,chzzk:false,trans:false,dc:false,dark:false}}));
  await context.route('https://otp.bongextend.example.com/**',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset="utf-8"><style>body{font:18px Arial;padding:40px}input{font:28px monospace;padding:14px}h1{font-size:24px}</style><h1>인증번호 붙여넣기 확인</h1><input id="code" autocomplete="one-time-code"><input id="blocked"><script>document.querySelector("#blocked").addEventListener("paste",e=>e.preventDefault())</script>'}));
  const page=await context.newPage();await page.goto('https://otp.bongextend.example.com/');await page.bringToFront();
  // 배경이 메일 처리기와 클립보드 도우미를 다 준비할 때까지 잠깐 기다려요.
  await worker.evaluate(async()=>{for(let i=0;i<100;i++){if(typeof globalThis.BongExtendHandleOtpMails==='function'&&typeof globalThis.sendToOffscreenDoc==='function')break;await new Promise(r=>setTimeout(r,50))}});await new Promise(r=>setTimeout(r,1500));
  const copy=async(id,code)=>worker.evaluate(async({id,code})=>{
   globalThis.__otpMarks??=[];const mail={id,title:`Your verification code ${code}`,issued:new Date().toISOString(),account:{id:990,getEmail:()=> 'fixture@example.invalid'},getThread:async function(){return this},getLastMessageText:async()=>`Verification code: ${code}`,markAsRead:async()=>{__otpMarks.push(id)}};
   const result=await globalThis.BongExtendHandleOtpMails([mail]);return result;
  },{id,code});
  const marks=()=>worker.evaluate(()=>globalThis.__otpMarks||[]);
  const paste=async(selector='#code')=>{await page.locator(selector).focus();await page.keyboard.press('Control+A');await page.keyboard.press('Control+V');};
  const waitMarks=n=>worker.evaluate(async n=>{for(let i=0;i<150;i++){if((globalThis.__otpMarks||[]).length>=n)return;await new Promise(r=>setTimeout(r,20))}},n);
  // 인증번호를 찾아 복사하면 붙여넣기를 기다리지 않고 바로 읽음으로 해요.
  await copy('first','123456');await waitMarks(1);assert.deepEqual(await marks(),['first'],'copied code marks the mail read');
  await paste();await page.waitForFunction(()=>document.querySelector('#code').value==='123456');assert.deepEqual(await marks(),['first'],'paste does not mark twice');
  await copy('first','123456');assert.deepEqual(await marks(),['first'],'same mail is not handled twice');
  await copy('second','654321');await waitMarks(2);assert.deepEqual(await marks(),['first','second']);
  await worker.evaluate(async()=>{globalThis.__otpMarks.length;const mail={id:'plain',title:'안녕하세요',issued:new Date().toISOString(),account:{id:990,getEmail:()=> 'fixture@example.invalid'},getThread:async function(){return this},getLastMessageText:async()=>'그냥 메일이에요',markAsRead:async()=>{__otpMarks.push('plain')}};await globalThis.BongExtendHandleOtpMails([mail]);});await new Promise(r=>setTimeout(r,500));assert.deepEqual(await marks(),['first','second'],'mail without a code stays unread');
  await worker.evaluate(()=>chrome.storage.local.set({'core.mailOtpEnabled':false}));await copy('third','778899');await new Promise(r=>setTimeout(r,500));assert.deepEqual(await marks(),['first','second'],'OTP off leaves mail unread');
  await page.screenshot({path:path.join(folder,'paste.png')});console.log('PASS copied code -> mail read at once; no-code / OTP off / duplicate stay as they are');
 }finally{await context.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
