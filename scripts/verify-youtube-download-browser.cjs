// 유튜브 '다운로드' 버튼을 시험용 크롬에서 확인해요. 가짜 유튜브 화면과 가짜 yt-dlp를 써서 인터넷이 필요 없어요.
// 먼저: native/video-rs 에서 cargo build --bins, 그리고 bun run build
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),bin='D:/BuildTemp/BongExtend/video-rs/debug',T='D:/BuildTemp/BongExtend/yt-button-test';
const HOST='com.bongextend.videotest',REG='HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\'+HOST;
const page=`<!doctype html><html dark><meta charset=utf-8><body style="margin:0;background:#0f0f0f;color:#eee"><ytd-watch-metadata style="display:block;width:calc(100vw - 40px);margin:20px"><div style="display:flex"><div id="owner" style="display:flex;align-items:center;flex:none;margin-right:32px"><span>채널 이름</span></div><div id="actions" style="flex:1">좋아요 공유</div></div></ytd-watch-metadata></body></html>`;
const files=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(d,e.name)):[path.join(d,e.name)]);
(async()=>{
 fs.rmSync(T,{recursive:true,force:true});fs.mkdirSync(T+'/helper',{recursive:true});fs.mkdirSync(T+'/home/Downloads',{recursive:true});
 fs.copyFileSync(bin+'/bongextend-video-host.exe',T+'/helper/host.exe');fs.copyFileSync(bin+'/fake-ytdlp.exe',T+'/helper/yt-dlp.exe');fs.writeFileSync(T+'/helper/config.json','{"runtime":"node"}');
 // 보조 프로그램만 시험용 사용자 폴더를 쓰게 해요(진짜 다운로드 폴더를 건드리지 않아요).
 fs.writeFileSync(T+'/helper/run.cmd',`@echo off\r\nset "USERPROFILE=${path.resolve(T,'home')}"\r\n"%~dp0host.exe"\r\n`);
 const ext=path.join(T,'ext');fs.cpSync(path.join(root,'.output/chrome-mv3'),ext,{recursive:true});
 const mf=path.join(ext,'manifest.json'),m=JSON.parse(fs.readFileSync(mf));m.host_permissions.push('https://*/*');fs.writeFileSync(mf,JSON.stringify(m));
 // 사용자의 진짜 보조 프로그램과 섞이지 않게 시험용 이름으로 바꿔요.
 for(const f of files(ext).filter(f=>f.endsWith('.js'))){const s=fs.readFileSync(f,'utf8');if(s.includes('com.bongextend.video'))fs.writeFileSync(f,s.replaceAll('com.bongextend.video',HOST));}
 const ctx=await chromium.launchPersistentContext(path.join(T,'profile'),{channel:'chrome',headless:false,ignoreDefaultArgs:['--disable-extensions'],args:['--enable-unsafe-extension-debugging','--window-position=-3000,0'],viewport:{width:1200,height:500}});
 ctx.setDefaultTimeout(20000);
 try{
  await(await ctx.browser().newBrowserCDPSession()).send('Extensions.loadUnpacked',{path:ext});
  const w=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker'),id=new URL(w.url()).host;
  const man=path.resolve(T,'helper/host.json');fs.writeFileSync(man,JSON.stringify({name:HOST,description:'test',path:path.resolve(T,'helper/run.cmd'),type:'stdio',allowed_origins:[`chrome-extension://${id}/`]}));
  execFileSync('reg',['add',REG,'/ve','/d',man,'/f'],{stdio:'ignore'});
  await w.evaluate(()=>chrome.storage.local.set({'core.update:autoCheck':false}));await new Promise(r=>setTimeout(r,2500));
  await ctx.route('https://www.youtube.com/**',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:page}));
  const p=await ctx.newPage(),host=p.locator('#bongextend-yt-download'),b=host.locator('.main'),label=host.locator('.label'),note=host.locator('.note');
  const wait=re=>p.waitForFunction(s=>new RegExp(s).test(document.querySelector('#bongextend-yt-download')?.shadowRoot.querySelector('.label').textContent||''),re,{timeout:15000});
  await p.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ');await b.waitFor();assert.equal(await label.textContent(),'다운로드');
  assert.equal(await b.evaluate(e=>getComputedStyle(e).color),'rgb(241, 241, 241)');await p.screenshot({path:T+'/idle.png',clip:{x:0,y:0,width:700,height:110}});
  await b.evaluate(e=>e.click());assert.equal(await label.textContent(),'다운로드','page scripts cannot start a download');
  await b.click();await wait('저장 완료');
  assert.deepEqual(files(T+'/home/Downloads').map(f=>path.relative(T+'/home/Downloads',f)),['가짜 영상 [aqz-KE-bpKQ].mp3'],'saved straight into Downloads');
  await wait('^다운로드$');console.log('download ok');
  // 주소만 바뀌는 이동
  await p.evaluate(()=>{history.pushState({},'','/watch?v=failfailfai');document.dispatchEvent(new CustomEvent('yt-navigate-finish'));});await p.waitForTimeout(500);assert.equal(await host.count(),1);
  await b.click();await wait('다시 받기');assert.match(await note.textContent(),/받을 수 없어요/);await p.screenshot({path:T+'/error.png',clip:{x:0,y:0,width:700,height:160}});console.log('error ok');
  await p.evaluate(()=>history.pushState({},'','/watch?v=slowslowslo'));await wait('^다운로드$');await b.click();await wait('받는 중');
  const other=await ctx.newPage();await other.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ');await other.locator('#bongextend-yt-download .main').click();await other.waitForTimeout(500);
  assert.match(await other.locator('#bongextend-yt-download .note').textContent(),/다른 영상을 받고 있어요/);await other.close();
  await p.reload();await wait('받는 중');await p.screenshot({path:T+'/busy.png',clip:{x:0,y:0,width:700,height:110}});
  await host.locator('.stop').click();await wait('^다운로드$');assert.equal(await note.isVisible(),false);console.log('reload and stop ok');
  await p.setViewportSize({width:640,height:500});await p.waitForTimeout(1300);assert.equal(await label.isVisible(),false);
  await p.evaluate(()=>history.pushState({},'','/results?search_query=x'));await p.waitForTimeout(1300);assert.equal(await host.count(),0);console.log('narrow and search page ok');
  execFileSync('reg',['delete',REG,'/f'],{stdio:'ignore'});await p.evaluate(()=>history.pushState({},'','/watch?v=aqz-KE-bpKQ'));await b.waitFor();
  const opened=ctx.waitForEvent('page');await b.click();const setup=await opened;await setup.waitForURL(/video-downloader\.html/);assert.match(await note.textContent(),/PC 연결/);console.log('missing helper ok');
  await w.evaluate(()=>chrome.storage.local.set({'core.modules':{download:false}}));await p.reload();await p.waitForTimeout(2000);assert.equal(await host.count(),0);console.log('module off ok');
 }finally{await ctx.close();try{execFileSync('reg',['delete',REG,'/f'],{stdio:'ignore'});}catch{}}
 console.log('YouTube download button verified');
})().catch(e=>{console.error(e);process.exit(1);});
