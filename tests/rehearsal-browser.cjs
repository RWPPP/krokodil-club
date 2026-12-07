// Run with playwright-core installed and Chromium available.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve('docs');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{
 const p=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(!p.startsWith(root+'/')||!fs.existsSync(p)||!fs.statSync(p).isFile()){res.writeHead(404).end();return}
 res.setHeader('Content-Type',mime[path.extname(p)]||'application/octet-stream');
 fs.createReadStream(p).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try{
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
 await page.clock.setFixedTime(new Date('2026-12-07T10:00:00+03:00'));
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',async d=>d.accept());
 let member=false,vk=true,enabled=true,own=[],writes=[];
 const firstMonday='2026-08-31',week='2026-12-14',drum='even-0-18452015',freeDrum='even-1-17101840';
 const existing={slotId:drum,instrument:'drums',name:'<b>Дима</b>'};
 await page.route('**/club-api/**',async route=>{
  const {pathname}=new URL(route.request().url()), {action,payload}=route.request().postDataJSON()||{};
  const send=json=>route.fulfill({json});
  if(pathname.endsWith('/signup'))return send({access_token:'test-token',expires_at:9999999999});
  if(pathname.endsWith('/logout')){vk=false;member=false;return route.fulfill({status:204})}
  if(pathname.endsWith('/club_maintenance'))return send({mode:'off'});
  if(pathname.endsWith('/club_portal'))return send({admin:false,profile:vk?{name:'Маша'}:null,upcoming:[],attendance:[],recentBookings:[],visitDates:[],theme:null,studentCard:{bookings:own,tasks:[],history:[]}});
  if(action==='rehearsal_join'){writes.push(action);member=true}
  if(action==='rehearsal_book'){writes.push(action);own=[{id:'a1',revision:1,canCancel:true,monday:week,slotId:payload.slotId,status:'assigned',name:'Маша',instrument:payload.instrument,preferences:[payload.slotId]}]}
  if(action==='cancel'){writes.push(action);own=[]}
  return send({monday:payload?.monday||week,admin:false,firstMonday,bookings:own,extras:{},
   occupancy:{[drum+'|drums']:1,...(own.length?{[freeDrum+'|drums']:1}:{})},
   rehearsal:{enabled,vk,member,...(member&&enabled?{roster:[existing,...own]}:{})}
  });
 });
 await page.goto('http://127.0.0.1:'+server.address().port+'/index.html');
 await page.waitForFunction(()=>document.querySelector('#siteLoader').hidden);
 await page.locator('#rehearsalInvite').fill('0123456789abcdef01234567');
 assert.equal(await page.getByText(/Дима/).count(),0);
 await page.getByRole('button',{name:'Открыть расписание клуба'}).click();
 await page.getByText(/Дима/).first().waitFor();
 if(process.env.REHEARSAL_SCREENSHOT)await page.locator('#schedule .day').first().screenshot({path:process.env.REHEARSAL_SCREENSHOT});
 assert.equal(await page.locator('#schedule b').count(),0,'roster is literal text, not HTML');
 await page.locator('#instrument').selectOption('drums');
 assert.equal(await page.locator('.slot').filter({hasText:'Дима'}).getByRole('button',{name:'Мест нет'}).isDisabled(),true);
 await page.locator('.slot').filter({hasText:'17:10–18:40'}).getByRole('button',{name:'Выбрать',exact:true}).first().click();
 await page.locator('#submitBtn').click();
 await page.locator('#u2BookingStatus').getByText('Запись подтверждена.').waitFor();
 assert.equal(own[0].slotId,freeDrum);
 await page.getByRole('button',{name:'Личный кабинет',exact:true}).click();
 await page.getByRole('button',{name:'Отменить запись',exact:true}).click();
 await page.waitForFunction(()=>!document.querySelector('#u2Availability').textContent.includes('Назначенное занятие'));
 await page.getByRole('button',{name:'Запись на занятия',exact:true}).click();
 await page.locator('.slot').getByText('Барабаны: Свободно мест: 1',{exact:true}).first().waitFor();
 assert.deepEqual(writes,['rehearsal_join','rehearsal_book','cancel']);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.getByRole('button',{name:'Личный кабинет',exact:true}).click();
 await page.locator('#studentLogout').click();
 await page.getByText('Войди через ВК, чтобы открыть расписание участников клуба.').waitFor();
 assert.equal(await page.getByText(/Дима/).count(),0);
 await page.waitForFunction(()=>onlineReady===true&&rehearsalState.vk===false);
 enabled=false;
 await page.evaluate(()=>refreshData());
 assert.equal(await page.locator('#rehearsalJoin').isVisible(),false);
 assert.equal(await page.locator('#schedule').getByRole('button',{name:/Могу прийти/}).count()>0,true);
 assert.deepEqual(errors,[]);
 console.log('OK: mobile Chromium sign-in gating, escaped roster, direct booking, cabinet cancellation, logout, legacy mode');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
