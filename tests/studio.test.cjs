const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
let browser,server,origin;
before(async()=>{
 server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname;
  const file=path.resolve(root,pathname.slice('/flow/'.length)||'index.html');
  if(!pathname.startsWith('/flow/')||!file.startsWith(root+path.sep)){res.writeHead(404);return res.end();}
  const type={'.css':'text/css','.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
  fs.readFile(file,(err,bytes)=>{res.writeHead(err?404:200,{'Content-Type':type[path.extname(file)]||'text/plain'});res.end(err?'Missing':bytes);});
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 origin='http://127.0.0.1:'+server.address().port+'/flow/';
 browser=await chromium.launch({headless:true});
});
after(async()=>{await browser?.close();await new Promise(r=>server.close(r));});
async function open(t,width=1440,height=900){
 const c=await browser.newContext({viewport:{width,height},hasTouch:true});
 t.after(()=>c.close());
 await c.route('https://**/*',r=>r.abort());
 const p=await c.newPage();p.setDefaultTimeout(6500);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 t.after(()=>assert.deepEqual(errors,[]));
 await p.goto(origin);await ready(p);return p;
}
const ready=p=>p.waitForFunction(()=>document.getElementById('chart-state').textContent==='Program mapped');
const source='int twice(int n){\n  return n*2;\n}\nint main(){\n  int x=twice(3);\n  printf("%d",x);\n  return 0;\n}';
async function generate(p,s=source){await p.fill('#ta',s);await p.click('#go');await ready(p);}
async function drag(p,locator,dx,dy){
 const b=await locator.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
 await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+dx,y+dy,{steps:10});await p.mouse.up();
}
const shape=(p,kind)=>p.locator('#stage [data-kind="'+kind+'"]').first();
test('dragging over text pans without selecting text or opening a node',async t=>{
 const p=await open(t);await generate(p);
 const initial=await p.getAttribute('#vp','transform');
 await drag(p,shape(p,'call'),65,23);
 assert.notEqual(await p.getAttribute('#vp','transform'),initial);
 assert.equal(await p.evaluate(()=>String(getSelection())), '');
 assert.ok(await p.isHidden('#selection-bar'));
 assert.equal(await p.getAttribute('#vp [data-function]','data-function'),'main');
 await p.click('#xp');
 assert.notEqual(await p.locator('#exb').evaluate(e=>getComputedStyle(e).userSelect),'none');
});
test('source, diagram, internal calls, back and function map stay linked',async t=>{
 const p=await open(t);await generate(p);
 await shape(p,'call').click();
 assert.equal(await p.textContent('#g .line-match'),'5');
 await p.click('#call-destinations button');
 assert.equal(await p.getAttribute('#vp [data-function]','data-function'),'twice');
 await p.click('#call-back');
 assert.equal(await p.getAttribute('#vp [data-function]','data-function'),'main');
 await p.locator('#ta').evaluate(e=>{e.focus();e.setSelectionRange(e.value.indexOf('return n'),e.value.indexOf('return n'));e.dispatchEvent(new Event('click'));});
 await p.waitForSelector('#vp [data-function="twice"] .node-selected');
 assert.equal(await p.textContent('#g .line-match'),'2');
 await p.click('#call-map');
 await p.locator('.call-row').first().locator('button').first().click();
 assert.equal(await p.getAttribute('#vp [data-function]','data-function'),'main');
 await p.locator('#ta').fill('int main(){}');
 assert.equal(await p.locator('#g .line-match').count(),0);
 assert.ok(await p.isDisabled('#simulate'));
});
test('manual move reroutes a node, undo and relabel affect exports only',async t=>{
 const p=await open(t);await generate(p);
 const svg=()=>p.evaluate(()=>svgStr());
 const original=await svg();
 await p.click('#studio-edit');
 await drag(p,shape(p,'out'),70,2);
 assert.notEqual(await svg(),original);
 await p.click('#node-undo');
 assert.equal(await svg(),original);
 await shape(p,'out').click();
 await p.click('#node-label');await p.fill('#node-input','Display <answer> & finish');
 await p.getByRole('button',{name:'Apply label'}).click();
 await p.waitForSelector('#studio-modal',{state:'hidden'});
 assert.match(await svg(),/Display &lt;answer&gt; &amp; finish/);
 assert.equal(await p.inputValue('#ta'),source);
 await p.click('#go');await ready(p);assert.equal(await svg(),original);
});
test('simulator follows function calls and table can seek to the original shape',async t=>{
 const p=await open(t);await generate(p);
 await p.click('#simulate');await p.click('#trace-run');await p.click('#trace-next');
 assert.equal(await p.getAttribute('#vp [data-function]','data-function'),'twice');
 await p.click('#trace-table');
 assert.match(await p.textContent('#modal-content pre'),/6/);
 await p.locator('#modal-content tbody tr').last().locator('button').click();
 assert.match(await p.textContent('#trace-values'),/x = 6/);
 assert.equal(await p.getAttribute('#vp [data-function]','data-function'),'main');
 await p.click('#trace-play');await p.click('#trace-close');
 assert.ok(await p.isHidden('#trace'));
});
test('splitter, live generation, history, collapse and mini-map survive normal edits',async t=>{
 const p=await open(t);
 const first=await p.inputValue('#ta');
 const start=(await p.locator('#editor').boundingBox()).width;
 await drag(p,p.locator('#splitter'),80,0);
 assert.ok((await p.locator('#editor').boundingBox()).width>start+50);
 await p.click('#collapse-editor');assert.ok(await p.isHidden('#editor'));
 await p.click('#collapse-editor');assert.ok(await p.isVisible('#editor'));
 await p.click('#studio-live');await p.fill('#ta',source);await ready(p);
 await p.click('#studio-mini');await p.click('#zi');await p.click('#miniature svg');
 assert.ok(await p.isVisible('#overview-window'));
 await p.click('#history-open');
 await p.locator('.history-version').last().locator('summary').click();
 await p.locator('.history-version').last().locator('button').click();await ready(p);
 assert.equal(await p.inputValue('#ta'),first);
 await p.reload();await p.waitForSelector('#studio-live');
 assert.equal(await p.getAttribute('#studio-live','aria-pressed'),'true');
 assert.ok((await p.locator('#editor').boundingBox()).width>start+50);
});
test('read-only links show a passive snapshot without an editor',async t=>{
 const p=await open(t);await generate(p);
 await p.click('#exm');await p.click('#snapshot-open');
 const input=p.getByRole('textbox',{name:'Diagram link'});await input.waitFor();
 const url=await input.inputValue();
 assert.ok(url.startsWith(origin+'view.html#'));
 const view=await p.context().newPage();view.setDefaultTimeout(6000);
 await view.goto(url);await view.waitForSelector('#diagram');
 assert.ok(await view.locator('#diagram').evaluate(e=>e.naturalWidth>0));
 assert.equal(await view.locator('textarea').count(),0);
 await view.click('#zoom');assert.equal(await view.textContent('#zoom'),'Fit diagram');
 await view.goto(origin+'view.html#broken');await view.reload();
 await view.waitForFunction(()=>document.querySelector('#message').textContent.includes('incomplete'));
});
test('opt-in shell loads offline and still generates fresh charts',async t=>{
 const p=await open(t);
 await p.click('#offline-open');await p.getByRole('button',{name:'Save for offline use'}).click();
 await p.waitForFunction(()=>document.getElementById('modal-content').innerText.includes('Ready offline'),null,{timeout:20000});
 await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await p.context().setOffline(true);
 await p.reload();await p.waitForSelector('#go');
 await generate(p,'int main(){printf("Offline works");return 0;}');
 assert.match(await p.textContent('#vp'),/Offline works/);
});
test('narrow screens retain reachable actions and fit the workspace',async t=>{
 const p=await open(t,320,680);await generate(p);
 for(const width of [320,360,390,600,861,980,1280]){
  await p.setViewportSize({width,height:720});
  const issues=await p.evaluate(()=>{
    const problems=[];
    for(const id of ['pane','editor','generator','page-nav','trace','stage']){
      const e=document.getElementById(id);
      if(e.clientWidth&&e.scrollWidth>e.clientWidth+2)problems.push([id,e.clientWidth,e.scrollWidth]);
    }
    if(document.documentElement.scrollWidth>innerWidth)problems.push('page');
    return problems;
  });
  assert.deepEqual(issues,[],String(width)+JSON.stringify(issues));
 }
});
test('keyboard navigation and selectable text stay available while canvas panning is isolated',async t=>{
 const p=await open(t);
 await generate(p);
 await p.click('#call-map');
 await p.waitForSelector('.call-picture button');
 assert.equal(await p.locator('.call-picture button').count(),2);
 await p.click('#modal-close');
 await p.locator('#stage').press(']');
 assert.ok(await p.isVisible('#selection-bar'));
 await p.locator('#stage').press('Escape');
 assert.ok(await p.isHidden('#selection-bar'));
 await p.click('#pcb');
 assert.notEqual(await p.locator('#psb').evaluate(e=>getComputedStyle(e).userSelect),'none');
});
test('live error recovery does not change the caret while typing',async t=>{
 const p=await open(t);
 await p.click('#studio-live');await p.fill('#ta','int main(){\n bad +\n}');
 await p.waitForSelector('#err',{timeout:3500});
 const pos=await p.locator('#ta').evaluate(e=>[e.selectionStart,e.selectionEnd,e.value.length]);
 assert.deepEqual(pos,[pos[2],pos[2],pos[2]]);
 await p.fill('#ta','int main(){return 2;}');await ready(p);
 assert.ok(await p.isHidden('#err'));
});
test('fullscreen has presentation controls and fit is preserved on exit',async t=>{
 const p=await open(t);
 await p.click('#fs');await p.waitForSelector('#pane.presenting');
 assert.ok(await p.isVisible('#fit'));assert.ok(await p.isVisible('#fs'));
 assert.ok(await p.isHidden('#pane .diagram-toolbar'));
 await p.click('#fs');await p.waitForSelector('#pane.presenting',{state:'detached'});
 assert.ok(await p.isVisible('#pane .diagram-toolbar'));
});
test('touch pan over an SVG label does not select text or activate its shape',async t=>{
 const p=await open(t,390,844);await generate(p);
 await p.click('#view-flowchart');await p.waitForTimeout(400);
 const target=shape(p,'call');
 await target.scrollIntoViewIfNeeded();
 const box=await target.boundingBox();
 const cdp=await p.context().newCDPSession(p);
 const touch=(type,dx=0)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:box.x+box.width/2+dx,y:box.y+box.height/2,id:1}]});
 const before=await p.getAttribute('#vp','transform');
 await touch('touchStart');await touch('touchMove',10);await touch('touchMove',44);await touch('touchEnd');
 await p.waitForFunction(initial=>document.getElementById('vp').getAttribute('transform')!==initial,before);
 assert.equal(await p.evaluate(()=>String(getSelection())),'');
 assert.ok(await p.isHidden('#selection-bar'));
 assert.ok(await p.isVisible('#vp [data-function="main"]'));
});
test('live generation and diagram editing can be toggled without stale traces',async t=>{
 const p=await open(t,1280,720);await generate(p);
 await p.click('#simulate');await p.click('#trace-run');await p.click('#trace-play');
 await p.fill('#trace-input','2');
 assert.ok(await p.isHidden('#playback'));
 assert.ok(await p.isDisabled('#trace-table'));
 await p.click('#trace-run');await p.click('#studio-edit');assert.ok(await p.isHidden('#trace'));
 await p.click('#studio-live');await p.fill('#ta','int main(){return 0;}');
 await ready(p);assert.ok(await p.isHidden('#selection-bar'));assert.ok(await p.isHidden('#page-nav'));
 assert.equal(await p.getAttribute('#studio-edit','aria-pressed'),'false');
});
test('live arrows track a zoomed drag and dropping or undoing keeps the viewport stable',async t=>{
 const p=await open(t);await generate(p);
 await p.click('#studio-edit');await p.click('#zi');await p.click('#zi');
 await p.locator('#stage > svg').evaluate(svg=>Promise.all(svg.getAnimations().map(a=>a.finished)));
 const node=shape(p,'out'),fixed=shape(p,'call');
 const snapshot=async()=>p.evaluate(()=>{
   const id=stage.querySelector('[data-kind="out"]').dataset.node;
   const edges=charts[cur].layout.edges.filter(e=>e.source===id||e.target===id);
   return {zoom:V.k,paths:edges.map(e=>vp.querySelector('[data-edge="'+e.id+'"]').getAttribute('d'))};
 });
 const a=await node.boundingBox(),b=await fixed.boundingBox(),before=await snapshot();
 assert.ok(before.paths.length>=2);
 const x=a.x+a.width/2,y=a.y+a.height/2;
 await p.mouse.move(x,y);await p.mouse.down();
 for(const dx of [-60,-155]){
   await p.mouse.move(x+dx,y+3,{steps:5});
   await p.waitForFunction(dx=>Math.abs((document.querySelector('#stage [data-kind="out"]').transform.baseVal[0]?.matrix.e??0)*V.k-dx)<1,dx);
   const now=await snapshot();
   assert.ok(now.paths.every((d,i)=>d!==before.paths[i]));
   assert.equal(now.zoom,before.zoom);
 }
 await p.mouse.up();
 const near=(a,b)=>assert.ok(Math.abs(a-b)<1,a+' vs '+b);
 const dropped=await node.boundingBox();
 near(dropped.x+dropped.width/2,x-155);near(dropped.y+dropped.height/2,y+3);
 near((await fixed.boundingBox()).x,b.x);near((await fixed.boundingBox()).y,b.y);
 assert.equal((await snapshot()).zoom,before.zoom);
 await p.click('#node-undo');
 near((await node.boundingBox()).x,a.x);near((await node.boundingBox()).y,a.y);
 assert.deepEqual(await snapshot(),before);
});
test('running from the helper tab traces the program and explains missing array inputs',async t=>{
 const p=await open(t);
 await generate(p,[
   'void process(int *a, int n, int *total){',
   '  *total = 0;',
   '  for(int i=0;i<n;i++) *total = *total + *(a+i);',
   '}',
   'int main(){',
   '  int a[100], n, i, total;',
   '  scanf("%d", &n);',
   '  for(i=0;i<n;i++) scanf("%d", &a[i]);',
   '  process(a,n,&total);',
   '  printf("%d", total);',
   '  return 0;',
   '}'
 ].join('\n'));
 await p.click('#function-page > :last-child');await p.click('#simulate');
 await p.fill('#trace-input','3, 4, 5');await p.click('#trace-run');
 assert.match(await p.textContent('#trace-error'),/main.*Line 8.*input 4.*a\[2\]/);
 await p.click('#trace-next');assert.ok(await p.isVisible('#trace-error'));
 await p.fill('#trace-input','3, 4, 5, -2');await p.click('#trace-run');
 assert.equal(await p.textContent('#trace-error'),'');
 assert.equal(await p.getAttribute('#vp [data-function]','data-function'),'main');
 await p.click('#trace-table');
 await p.locator('#modal-content tbody tr').filter({hasText:'ENTER process'}).locator('button').click();
 assert.match(await p.textContent('#trace-stack'),/main.*process/);
 await p.click('#trace-table');
 await p.locator('#modal-content tbody tr').last().locator('button').click();
 assert.equal(await p.textContent('#trace-output'),'7');
});
