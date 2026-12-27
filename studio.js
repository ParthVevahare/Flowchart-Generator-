/* Workspace controls. The editor and graph renderer own source and geometry.
   This module keeps ephemeral interaction state separate from both. */
window.Studio=(()=>{
  'use strict';
  const main=$('generator'),pane=$('pane'),splitter=$('splitter');
  const prefKey='flowchart:workspace:v2';
  let prefs={width:38,collapsed:false,live:false,mini:false};
  try{
    const stored=JSON.parse(localStorage.getItem(prefKey));
    if(Number.isFinite(stored?.width))prefs.width=Math.max(25,Math.min(65,stored.width));
    for(const key of ['collapsed','mini','live'])prefs[key]=stored?.[key]===true;
  }catch{}
  const save=()=>{try{localStorage.setItem(prefKey,JSON.stringify(prefs));}catch{}};
  const pressed=(id,value)=>$(id).setAttribute('aria-pressed',String(value));
  function el(tag,text,cls){
    const node=document.createElement(tag);
    if(text!==undefined)node.textContent=text;
    if(cls)node.className=cls;
    return node;
  }
  function action(text,fn,cls){
    const b=el('button',text,cls);b.type='button';b.onclick=fn;return b;
  }
  const modal=$('studio-modal'),content=$('modal-content');
  let modalOwner;
  function openModal(title,owner){
    modalOwner=owner;
    $('modal-title').textContent=title;
    content.replaceChildren();
    if(!modal.open)modal.showModal();
    return content;
  }
  $('modal-close').onclick=()=>modal.close();
  modal.onclose=()=>{content.replaceChildren();modalOwner=null;};
  modal.addEventListener('click',e=>{
    if(e.target!==modal)return;
    const r=modal.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close();
  });
  let data=null,source='',language='',selected=null,editing=false,autoTimer,lastFunction=null;
  let back=[],undo=[],versions=[],trace=null,clock=null,frame=0,editTicket=0;
  const desktop=matchMedia('(min-width:861px)');
  const layout=()=>{
    const closed=prefs.collapsed&&desktop.matches;
    const width=main.clientWidth||1;
    const min=Math.max(25,32000/width),max=Math.min(65,100-46800/width);
    const pct=desktop.matches?Math.max(min,Math.min(max,prefs.width)):prefs.width;
    main.style.setProperty('--editor-width',pct+'%');
    main.classList.toggle('collapsed',closed);
    $('collapse-editor').setAttribute('aria-expanded',String(!closed));
    $('collapse-editor').title=closed?'Show source editor':'Hide source editor';
    splitter.setAttribute('aria-valuemin',Math.round(min));
    splitter.setAttribute('aria-valuemax',Math.round(max));
    splitter.setAttribute('aria-valuenow',Math.round(pct));
    if(vp)fit();
    return pct;
  };
  function resize(pct){prefs.width=Math.min(65,Math.max(25,pct));layout();}
  let resizing=null;
  splitter.onpointerdown=e=>{
    if(e.button!==0)return;
    e.preventDefault();splitter.setPointerCapture(e.pointerId);resizing=e.pointerId;main.classList.add('resizing');
  };
  splitter.onpointermove=e=>{
    if(e.pointerId!==resizing)return;
    const r=main.getBoundingClientRect();resize(100*(e.clientX-r.left-8)/r.width);
  };
  splitter.onlostpointercapture=()=>{resizing=null;main.classList.remove('resizing');save();};
  splitter.ondblclick=()=>{resize(38);save();};
  splitter.onkeydown=e=>{
    const next={ArrowLeft:layoutWidth()-2,ArrowRight:layoutWidth()+2,Home:25,End:65,Enter:38}[e.key];
    if(Number.isFinite(next)){e.preventDefault();resize(next);save();}
  };
  function layoutWidth(){return Number(splitter.getAttribute('aria-valuenow'));}
  $('collapse-editor').onclick=()=>{prefs.collapsed=!prefs.collapsed;layout();save();};
  window.addEventListener('resize',layout);
  layout();

  // Persistence is per-document and opt-in. Never mix private programs or
  // write a cloud version into the guest history during an account transition.
  const historyKey=(uid,id)=>'flowchart:versions:v1:'+JSON.stringify([uid||'guest',id||'draft']);
  let versionKey=historyKey(),remember=false;
  function loadVersions(){
    versions=[];remember=false;
    try{
      const records=JSON.parse(localStorage.getItem(versionKey));
      if(!Array.isArray(records))return;
      versions=records.slice(0,24).filter(v=>typeof v?.text==='string'&&v.text.length<=180000&&
        ['auto','c','python','java'].includes(v.lang)&&typeof v.kind==='string'&&Number.isFinite(Date.parse(v.time)))
        .map(v=>({...v,time:new Date(v.time)}));
      remember=true;
    }catch{}
  }
  function saveVersions(){
    if(!remember)return;
    try{
      let length=0;
      const records=versions.filter(v=>(length+=v.text.length)<=450000);
      localStorage.setItem(versionKey,JSON.stringify(records));
    }catch{
      remember=false;
      toast('Browser storage full or unavailable. New versions will stay in this tab.');
    }
  }
  loadVersions();
  function checkpoint(text,lang,kind='Generated'){
    if(!text.trim()||text.length>180000)return;
    if(versions[0]?.text===text&&versions[0]?.lang===lang)return;
    versions.unshift({text,lang,kind,time:new Date()});
    versions.length=Math.min(versions.length,24);saveVersions();
  }
  function saved(uid,record){
    if(versionKey===historyKey(uid,record.id))checkpoint(record.sourceCode,record.language,'Autosaved');
  }
  function documentChanged(uid,id){
    clearTimeout(autoTimer);
    versionKey=historyKey(uid,id);loadVersions();back=[];source='';lastFunction=null;
    if(modal.open)modal.close();
    content.replaceChildren();
    if(prefs.collapsed&&uid){prefs.collapsed=false;layout();}
  }
  function history(){
    const root=openModal('Version history','history');
    root.append(el('p','Restoring replaces your current code. Autosave still applies.'));
    const label=el('label',undefined,'keep-versions'),check=el('input');
    check.type='checkbox';check.checked=remember;
    label.append(check,' Keep history for this program on this device');
    root.append(label,el('p','Copies stay on this device after sign-out. Turn this off to delete them.'));
    check.onchange=()=>{
      if(check.checked){remember=true;saveVersions();check.checked=remember;}
      else try{localStorage.removeItem(versionKey);remember=false;}
      catch{check.checked=true;toast('Could not remove saved versions.');}
    };
    const tools=el('div',undefined,'studio-row');
    const store=action('Save version',()=>{checkpoint(ta.value,$('lang').value,'Saved');history();},'pri');
    store.disabled=!ta.value.trim()||ta.readOnly;
    const clear=action('Clear history',()=>{
      if(!clear.dataset.ready){clear.dataset.ready='yes';clear.textContent='Confirm clear';return;}
      versions=[];saveVersions();history();
    });
    clear.disabled=!versions.length;tools.append(store,clear);root.append(tools);
    if(!versions.length)root.append(el('p','No versions yet.'));
    for(const version of versions){
      const item=el('details',undefined,'history-version');
      const summary=el('summary',version.kind+' · '+version.time.toLocaleString()+' · '+version.text.split('\n').length+' lines');
      const restore=action('Restore this version',()=>{
        if(ta.readOnly||!versions.includes(version))return;
        checkpoint(ta.value,$('lang').value,'Before restore');
        modal.close();$('lang').value=version.lang;ta.value=version.text;
        ta.dispatchEvent(new Event('input',{bubbles:true}));gen();
      });
      restore.disabled=ta.readOnly||version.text===ta.value&&version.lang===$('lang').value;
      item.append(summary,el('pre',version.text),restore);root.append(item);
    }
  }
  $('history-open').onclick=history;
  function status(){
    const pos=ta.selectionStart,before=ta.value.slice(0,pos);
    $('cursor-info').textContent='Ln '+before.split('\n').length+', Col '+(pos-before.lastIndexOf('\n'));
    const lang=$('lang').value==='auto'?codeTokens.dataset.language:$('lang').value;
    $('lang-info').textContent=({c:'C / C++',python:'Python',java:'Java'})[lang]||'Auto';
  }
  function schedule(){
    clearTimeout(autoTimer);status();
    if(prefs.live&&ta.value.trim()&&!ta.readOnly)autoTimer=setTimeout(()=>gen('live'),750);
  }
  ta.addEventListener('input',schedule);
  $('lang').addEventListener('change',schedule);
  $('studio-live').onclick=()=>{
    prefs.live=!prefs.live;pressed('studio-live',prefs.live);save();
    if(!data)schedule();
    toast(prefs.live?'Live generation on':'Live generation off');
  };
  pressed('studio-live',prefs.live);
  function resetSelection(){
    selected=null;
    $('selection-bar').hidden=true;
    $('selection-text').textContent='';
    $('call-destinations').replaceChildren();
    stage.querySelectorAll('.node-selected').forEach(n=>n.classList.remove('node-selected'));
    g.querySelectorAll('.line-match').forEach(n=>n.classList.remove('line-match'));
    ta.parentElement.style.removeProperty('--line-top');
    ta.parentElement.classList.remove('matched');
  }
  function invalidated(){
    gesture?.preview?.clear();pointers.clear();gesture=null;stage.classList.remove('dragging');
    editTicket++;clearTimeout(autoTimer);stopTrace(false);
    if(modal.open&&modalOwner!=='offline')modal.close();
    data=null;source='';language='';undo=[];back=[];editing=false;
    resetSelection();pressed('studio-edit',false);pane.classList.remove('editing');
    $('miniature').hidden=true;$('miniature').firstElementChild.replaceChildren();
    $('call-back').hidden=true;
    for(const id of ['simulate','studio-edit','studio-mini','call-map','snapshot-open'])$(id).disabled=true;
    queueMicrotask(status);
  }
  function generated(chart,text,lang,live){
    data=chart;source=text;language=lang;
    checkpoint(text,$('lang').value,live?'Live':'Generated');
    for(const id of ['simulate','studio-edit','studio-mini','call-map','snapshot-open'])$(id).disabled=false;
    status();
    return live?Math.max(0,charts.findIndex(c=>c.name===lastFunction)):0;
  }
  function pageChanged(){
    resetSelection();
    lastFunction=charts[cur]?.name;
    $('call-back').hidden=!back.length;
    if(editing)editHint();
    renderMini();
  }
  const model=()=>data?.graph.functions[cur];
  const nodeElement=id=>vp?.querySelector('[data-node="'+id+'"]');
  const linesFor=n=>{
    if(trace?.rows[frame]?.id===n.id&&trace.rows[frame].index===cur)return [trace.rows[frame].line];
    return [...new Set([n.line,...n.statements.map(s=>s.l)].filter(Number.isInteger))];
  };
  function lineHighlight(n,scroll){
    const lines=linesFor(n),line=lines[0]||1;
    for(const l of lines)g.children[l-1]?.classList.add('line-match');
    const cs=getComputedStyle(ta),lh=parseFloat(cs.lineHeight),top=parseFloat(cs.paddingTop)+(line-1)*lh;
    if(scroll&&(top-ta.scrollTop<0||top+lh-ta.scrollTop>ta.clientHeight)){
      ta.scrollTop=Math.max(0,top-ta.clientHeight*.4);g.scrollTop=ta.scrollTop;syncCodeColors();
    }
    ta.parentElement.style.setProperty('--line-top',(top-ta.scrollTop)+'px');
    ta.parentElement.classList.add('matched');
  }
  ta.addEventListener('scroll',()=>{
    const n=model()?.nodes.find(n=>n.id===selected);
    if(n)lineHighlight(n,false);
  });
  function centerNode(id,zoom=false){
    const n=charts[cur]?.layout.nodes.find(n=>n.id===id);
    if(!n)return;
    const r=stage.getBoundingClientRect(),o=charts[cur].offset;
    const target=Math.min(1.12,(r.width-40)/n.width,(r.height-35)/n.height);
    if(zoom&&target>V.k)V.k=target;
    const x=o.x+n.x+n.width/2,y=o.y+n.y+n.height/2;
    const px=x*V.k+V.x,py=y*V.k+V.y;
    if(zoom||px-n.width*V.k/2<0||px+n.width*V.k/2>r.width||py-n.height*V.k/2<0||py+n.height*V.k/2>r.height){
      V.x=r.width/2-x*V.k;V.y=r.height/2-y*V.k;apply();
    }
  }
  function indexOfCall(name){return charts.findIndex(c=>c.name===name);}
  function visit(index){
    if(index<0||index>=charts.length)return;
    if(cur!==index){back.push({index:cur,id:selected});back=back.slice(-40);show(index);}
    else toast('Already viewing '+charts[index].disp);
  }
  $('call-back').onclick=()=>{
    const entry=back.pop();if(!entry)return;
    show(entry.index);if(entry.id)selectNode(entry.id,true);
  };
  function selectNode(id,focus=false,fromCode=false,keepView=false){
    const n=model()?.nodes.find(n=>n.id===id);
    if(!n)return;
    resetSelection();selected=id;nodeElement(id)?.classList.add('node-selected');
    lineHighlight(n,!fromCode);
    const open=!$('selection-bar').hidden;
    if(!trace){
      $('selection-bar').hidden=false;
      $('selection-text').textContent='L'+linesFor(n).join(', ')+' · '+n.t.replaceAll('\n',' · ');
      $('selection-text').title=n.t;
      $('node-label').hidden=!editing;$('node-undo').hidden=!editing;
      $('node-undo').disabled=!undo.length;
      if(!editing)for(const call of n.calls){
        const i=indexOfCall(call);
        if(i>=0&&i!==cur)$('call-destinations').append(action('Open '+call+' →',()=>visit(i)));
      }
    }
    if(keepView)return;
    if(!open&&!trace&&V.k<1){
      const c=charts[cur];
      if(c.H*V.k<=stage.clientHeight+65&&c.W*V.k<=stage.clientWidth+1)fit();
    }
    centerNode(id,focus);
  }
  let scheduled=false;
  function sourceSelection(){
    status();if(!data||trace||document.activeElement!==ta||source!==ta.value)return;
    const line=ta.value.slice(0,ta.selectionStart).split('\n').length;
    let match;
    for(const [index,graph] of data.graph.functions.entries()){
      for(const n of graph.nodes){
        if(!linesFor(n).includes(line))continue;
        const score=(n.k==='term'?0:4)+(n.k==='dec'?2:0)+(index===cur?1:0);
        if(!match||score>match.score)match={index,id:n.id,score};
      }
    }
    if(!match){resetSelection();if(editing)editHint();return;}
    if(match.index!==cur)show(match.index);
    selectNode(match.id,false,true);
  }
  function queueSelection(){
    if(scheduled)return;scheduled=true;
    requestAnimationFrame(()=>{scheduled=false;sourceSelection();});
  }
  for(const event of ['click','keyup','select','selectionchange'])ta.addEventListener(event,queueSelection);
  $('node-close').onclick=()=>{if(editing)toggleEdit();else resetSelection();};

  async function drawCalls(container,program){
    const graphs=program.graph.functions;
    if(graphs.length<2||typeof ELK==='undefined'){container.remove();return;}
    const children=graphs.map((g,i)=>({id:'f'+i,width:Math.max(110,Math.min(204,g.name.length*8+36)),height:39}));
    const edges=[];
    graphs.forEach((g,i)=>{
      const targets=new Set(g.nodes.flatMap(n=>n.calls).map(indexOfCall).filter(j=>j>=0));
      for(const j of targets)edges.push({id:'c'+edges.length,sources:['f'+i],targets:['f'+j]});
    });
    if(!edges.length){container.remove();return;}
    const diagram=await new ELK().layout({id:'root',layoutOptions:{
      'elk.algorithm':'layered','elk.direction':'RIGHT','elk.edgeRouting':'ORTHOGONAL',
      'elk.layered.spacing.nodeNodeBetweenLayers':'55','elk.spacing.nodeNode':'20'
    },children,edges});
    if(data!==program||!container.isConnected)return;
    const wrapper=el('div',undefined,'call-picture-inner');
    wrapper.style.width=diagram.width+'px';wrapper.style.height=diagram.height+'px';
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('width',diagram.width);svg.setAttribute('height',diagram.height);
    svg.setAttribute('aria-hidden','true');
    svg.innerHTML='<defs><marker id="call-tip" refX="8" refY="4" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L8 4L0 8Z" fill="currentColor"/></marker></defs>';
    for(const edge of diagram.edges){
      const s=edge.sections?.[0];if(!s)continue;
      const line=document.createElementNS('http://www.w3.org/2000/svg','path');
      line.setAttribute('d',pd([s.startPoint,...(s.bendPoints||[]),s.endPoint].map(p=>[p.x,p.y])));
      line.setAttribute('marker-end','url(#call-tip)');line.setAttribute('fill','none');line.setAttribute('stroke','currentColor');
      line.setAttribute('stroke-width','1.6');svg.append(line);
    }
    wrapper.append(svg);
    for(const n of diagram.children){
      const i=Number(n.id.slice(1)),button=action(graphs[i].name,()=>{modal.close();visit(i);},i===cur?'current':'');
      button.title=graphs[i].heading;
      Object.assign(button.style,{left:n.x+'px',top:n.y+'px',width:n.width+'px',height:n.height+'px'});
      wrapper.append(button);
    }
    container.append(wrapper);
  }
  // Accessible call graph: a row is a caller and its direct outgoing links.
  $('call-map').onclick=()=>{
    const root=openModal('Function map','calls');
    const diagram=el('div',undefined,'call-picture');
    root.append(diagram);
    drawCalls(diagram,data).catch(()=>diagram.remove());
    const list=el('div',undefined,'call-graph');
    data.graph.functions.forEach((graph,i)=>{
      const row=el('div',undefined,'call-row');
      const jump=index=>{modal.close();visit(index);};
      const origin=action(graph.disp||graph.heading,()=>jump(i),i===cur?'current':'');
      const links=el('div');
      const calls=new Set(graph.nodes.flatMap(n=>n.calls).map(indexOfCall).filter(j=>j>=0));
      for(const j of calls)links.append(action((j===i?'↻ ':'→ ')+charts[j].name,()=>jump(j)));
      if(!calls.size)links.append(el('span','No internal calls'));
      row.append(origin,links);list.append(row);
    });
    root.append(list);
  };

  // SVG overview has its own simplified geometry, with no duplicate SVG ids.
  const overview=$('miniature').firstElementChild;
  function renderMini(){
    const c=charts[cur];$('miniature').hidden=!prefs.mini||!c;
    pressed('studio-mini',prefs.mini);if(!c||!prefs.mini)return;
    overview.setAttribute('viewBox','0 0 '+c.W+' '+c.H);
    const {x,y}=c.offset;
    overview.innerHTML='<g transform="translate('+x+' '+y+')">'+
      c.layout.edges.map(e=>'<path d="'+pd(e.points.map(p=>[p.x,p.y]))+'" fill="none" stroke="currentColor" stroke-width="3"/>').join('')+
      c.layout.nodes.map(n=>'<rect x="'+n.x+'" y="'+n.y+'" width="'+n.width+'" height="'+n.height+'" fill="currentColor"/>').join('')+
      '</g><rect id="overview-window" fill="var(--ac)" fill-opacity=".12" stroke="var(--ac)" stroke-width="2.5" vector-effect="non-scaling-stroke"/>';
    viewport();
  }
  function viewport(){
    if(!prefs.mini||!vp)return;
    const rect=$('overview-window'),c=charts[cur];
    if(!rect||!c)return;
    const x=Math.max(0,-V.x/V.k),y=Math.max(0,-V.y/V.k);
    const width=Math.max(0,Math.min(c.W,(stage.clientWidth-V.x)/V.k)-x);
    const height=Math.max(0,Math.min(c.H,(stage.clientHeight-V.y)/V.k)-y);
    for(const [k,v] of Object.entries({x,y,width,height}))rect.setAttribute(k,v);
  }
  $('studio-mini').onclick=()=>{prefs.mini=!prefs.mini;save();renderMini();};
  function miniMove(e){
    const c=charts[cur];if(!c)return;
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(overview.getScreenCTM().inverse());
    V.x=stage.clientWidth/2-Math.max(0,Math.min(c.W,p.x))*V.k;
    V.y=stage.clientHeight/2-Math.max(0,Math.min(c.H,p.y))*V.k;apply();
  }
  overview.onpointerdown=e=>{overview.setPointerCapture(e.pointerId);miniMove(e);};
  overview.onpointermove=e=>{if(overview.hasPointerCapture(e.pointerId))miniMove(e);};

  // Each edit replaces a page object. Pending downloads can detect a stale page.
  function editHint(){
    $('selection-bar').hidden=false;
    $('selection-text').textContent='Drag to move · Click to edit';
    $('node-label').hidden=true;$('node-undo').hidden=false;$('node-undo').disabled=!undo.length;
  }
  function toggleEdit(){
    if(trace)stopTrace();
    editing=!editing;pressed('studio-edit',editing);pane.classList.toggle('editing',editing);
    const id=selected;resetSelection();
    if(editing){editHint();if(id)selectNode(id);}
  }
  $('studio-edit').onclick=toggleEdit;
  function replacePage(index,page,move){
    const before=charts[index],keepView=!!move&&index===cur;
    if(keepView){
      // Layout coordinates are normalized to new bounds on each move.
      // Cancel that shift, including changes to the page's centering margin.
      const a=before.layout.nodes.find(n=>n.id===move.id);
      const b=page.layout.nodes.find(n=>n.id===move.id);
      V.x+=(before.offset.x+a.x+move.dx-page.offset.x-b.x)*V.k;
      V.y+=(before.offset.y+a.y+move.dy-page.offset.y-b.y)*V.k;
    }
    charts=charts.slice();charts[index]=page;data.pages=charts;
    show(index,undefined,keepView);
  }
  function commit(layout,id,move){
    const page=data.makePage(layout,cur);
    undo.push({index:cur,page:charts[cur],move});if(undo.length>30)undo.shift();
    replacePage(cur,page,move);
    selectNode(id,false,false,!!move);
  }
  $('node-undo').onclick=()=>{
    const last=undo.pop();if(!last)return;
    editTicket++;
    const m=last.move;
    replacePage(last.index,last.page,m&&{id:m.id,dx:-m.dx,dy:-m.dy});
  };
  function rename(){
    const page=charts[cur],id=selected;
    const n=page.layout.nodes.find(n=>n.id===id);if(!n)return;
    const root=openModal('Edit diagram label','label');
    const input=el('textarea');input.rows=3;input.value=n.t;input.maxLength=360;input.id='node-input';
    const label=el('label','Display text');label.htmlFor=input.id;
    root.append(el('p','Regenerating resets diagram edits.'),label,input);
    const tools=el('div',undefined,'studio-row');
    const original=model().nodes.find(n=>n.id===id).t;
    const reset=action('Original wording',()=>{input.value=original;});
    const saveLabel=action('Apply label',async()=>{
      const text=input.value.trim();
      if(!text||text.length>360){input.setCustomValidity('Use 1 to 360 characters.');input.reportValidity();return;}
      if(page!==charts[cur]){modal.close();return;}
      const token=++editTicket;saveLabel.disabled=true;
      try{
        const graph=model();
        const labels=new Map(page.layout.nodes.map(n=>[n.id,n.t]));labels.set(id,text);
        const layout=await FlowGraph.layout({...graph,nodes:graph.nodes.map(n=>({...n,t:labels.get(n.id)}))},page.settings);
        if(token!==editTicket||charts[cur]!==page||!modal.open||modalOwner!=='label')return;
        modal.close();commit({...layout,panelW:Math.max(280,layout.width+24),panelH:layout.height+72},id);
      }catch(error){root.append(el('p',error.message,'studio-error'));saveLabel.disabled=false;}
    },'pri');
    input.oninput=()=>input.setCustomValidity('');
    tools.append(reset,saveLabel);root.append(tools);input.focus();input.select();
  }
  $('node-label').onclick=rename;

  // Pointer capture keeps drags continuous when the pointer leaves the canvas.
  // Never let a pointer that panned, pinched or cancelled turn into a click.
  const pointers=new Map();let gesture=null;
  function dragPreview({page,id}){
    const node=nodeElement(id),route=DiagramEdit.previewDrag(page.layout,id);
    const links=new Map();
    for(const edge of page.layout.edges){
      if(edge.source!==id&&edge.target!==id)continue;
      const path=vp.querySelector('[data-edge="'+edge.id+'"]');
      const label=vp.querySelector('[data-edge-label="'+edge.id+'"]');
      links.set(edge.id,{path,original:path.getAttribute('d'),label,pos:edge.labelPosition});
    }
    let frame=0,dx,dy;
    function paint(){
      frame=0;
      node.setAttribute('transform','translate('+dx+' '+dy+')');
      for(const edge of route(dx,dy)){
        const {path,label,pos}=links.get(edge.id),next=edge.labelPosition;
        path.setAttribute('d',page.connector(edge));
        if(label&&next)label.setAttribute('transform','translate('+(next.x-pos.x)+' '+(next.y-pos.y)+')');
      }
    }
    return {
      update(x,y){dx=x;dy=y;if(!frame)frame=requestAnimationFrame(paint);},
      clear(){
        cancelAnimationFrame(frame);
        node.removeAttribute('transform');
        for(const {path,original,label} of links.values()){
          path.setAttribute('d',original);label?.removeAttribute('transform');
        }
      }
    };
  }
  stage.addEventListener('selectstart',e=>e.preventDefault());
  stage.addEventListener('dragstart',e=>e.preventDefault());
  stage.onpointerdown=e=>{
    if(!vp||e.button!==0)return;
    e.preventDefault();
    const id=e.target.closest('[data-node]')?.dataset.node;
    stage.focus({preventScroll:true});stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointers.size===1){
      gesture={id,x:e.clientX,y:e.clientY,moved:false,page:charts[cur],drag:editing&&id};
    }else if(gesture){
      gesture.preview?.clear();gesture.preview=null;gesture.moved=true;gesture.drag=false;
    }
  };
  stage.onpointermove=e=>{
    const old=pointers.get(e.pointerId);
    if(!old||!gesture||gesture.page!==charts[cur])return;
    const x=e.clientX,y=e.clientY;
    if(!gesture.moved&&Math.hypot(x-gesture.x,y-gesture.y)<4)return;
    gesture.moved=true;stage.classList.add('dragging');
    if(pointers.size===1){
      if(gesture.drag){
        const dx=(x-gesture.x)/V.k,dy=(y-gesture.y)/V.k;
        gesture.preview??=dragPreview(gesture);
        gesture.preview.update(dx,dy);
      }else{V.x+=x-old.x;V.y+=y-old.y;apply();}
    }else if(pointers.size===2){
      const other=[...pointers].find(([k])=>k!==e.pointerId)[1];
      const d=Math.hypot(other.x-old.x,other.y-old.y);
      if(d>2)zoomAt((x+other.x)/2,(y+other.y)/2,Math.hypot(other.x-x,other.y-y)/d);
    }
    pointers.set(e.pointerId,{x,y});
  };
  function finishPointer(e){
    if(!pointers.delete(e.pointerId)||pointers.size)return;
    const end=gesture;gesture=null;stage.classList.remove('dragging');
    if(!end||end.page!==charts[cur])return;
    end.preview?.clear();
    if(e.type!=='pointerup'||trace)return;
    if(!end.moved&&Math.hypot(e.clientX-end.x,e.clientY-end.y)>=4)return;
    if(end.moved){
      if(end.drag){
        const id=end.id,dx=(e.clientX-end.x)/V.k,dy=(e.clientY-end.y)/V.k;
        try{commit(DiagramEdit.move(end.page.layout,id,dx,dy),id,{id,dx,dy});}
        catch(err){toast(err.message);}
      }
      return;
    }
    if(end.id)selectNode(end.id);
    else{resetSelection();if(editing)editHint();}
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(type,finishPointer);
  stage.addEventListener('dblclick',e=>{
    const id=e.target.closest('[data-node]')?.dataset.node;
    if(!id||trace)return;
    if(editing){selectNode(id);rename();return;}
    const calls=model().nodes.find(n=>n.id===id)?.calls||[];
    const target=calls.map(indexOfCall).find(i=>i>=0&&i!==cur);
    if(target!==undefined)visit(target);else centerNode(id,true);
  });
  stage.addEventListener('keydown',e=>{
    if(!model()||trace)return;
    if(e.key==='Escape'){if(editing)toggleEdit();else resetSelection();return;}
    if(e.key==='Enter'&&selected){
      if(editing)rename();else $('call-destinations').firstChild?.click();return;
    }
    if(e.key!=='['&&e.key!==']')return;
    e.preventDefault();
    const nodes=model().nodes,i=nodes.findIndex(n=>n.id===selected);
    selectNode(nodes[i<0?0:(i+nodes.length+(e.key===']'?1:-1))%nodes.length].id);
  });

  // Timelines and dry runs use the original graph, regardless of visual edits.
  function pause(){
    clearInterval(clock);clock=null;
    $('trace-play').innerHTML=icon('run');$('trace-play').setAttribute('aria-label','Play trace');
  }
  function stopTrace(refit=true){
    pause();trace=null;frame=0;
    $('trace').hidden=true;$('playback').hidden=true;$('trace-values').replaceChildren();
    $('trace-message').textContent='';$('trace-input').value='';
    $('trace-error').textContent='';$('trace-output').textContent='';
    $('trace-stack').hidden=true;$('trace-stack').textContent='';
    $('simulate').setAttribute('aria-expanded','false');
    stage.querySelectorAll('.edge-active').forEach(e=>e.classList.remove('edge-active'));
    resetSelection();
    if(refit&&vp)fit();
  }
  function renderFrame(i){
    if(!trace?.rows.length)return;
    frame=Math.max(0,Math.min(i,trace.rows.length-1));
    const row=trace.rows[frame];
    if(row.index!==cur)show(row.index);
    selectNode(row.id);
    stage.querySelectorAll('.edge-active').forEach(e=>e.classList.remove('edge-active'));
    if(row.edge)vp.querySelector('[data-edge="'+row.edge+'"]')?.classList.add('edge-active');
    $('trace-seek').value=frame;
    const stack=$('trace-stack');
    stack.hidden=charts.length===1;
    stack.textContent=row.stack.join('  →  ');
    stack.title=stack.textContent;
    $('trace-count').textContent=(frame+1)+' / '+trace.rows.length;
    $('trace-prev').disabled=frame===0;$('trace-next').disabled=frame===trace.rows.length-1;
    const last=frame===trace.rows.length-1;
    const caption='L'+row.line+' · '+row.statement.replaceAll('\n',' · ')+(row.note?' → '+row.note:'');
    $('trace-message').textContent=caption;
    $('trace-output').textContent=last?trace.output:'';
    const values=$('trace-values');values.replaceChildren();
    for(const [name,v] of row.vars){
      const chip=el('code',name+' = '+(v===undefined?'—':String(v)));
      if(trace.rows[frame-1]?.vars.find(([k])=>k===name)?.[1]!==v)chip.className='changed';
      values.append(chip);
    }
    if(!row.vars.length)values.append(el('span','No variables yet'));
    if(last)pause();
    centerNode(row.id);

  }
  $('simulate').onclick=()=>{
    if(trace){stopTrace();return;}
    if(editing)toggleEdit();
    if($('xp').classList.contains('on'))$('xp').click();
    if($('pcb').classList.contains('on'))$('pcb').click();
    resetSelection();trace={rows:[]};
    $('trace').hidden=false;$('simulate').setAttribute('aria-expanded','true');
    $('trace-message').classList.remove('studio-error');
    const entry=charts.find(c=>c.isEntry);
    $('trace-message').textContent=data.advanced?'Simulation doesn’t support this syntax.':
      entry?'Program · '+entry.name+'()':'No entry point · Running '+charts[cur].name+'() only';
    $('trace-run').disabled=!!data.advanced;
    $('trace-table').disabled=true;
    $('trace-input').focus({preventScroll:true});fit();
  };
  $('trace-close').onclick=()=>stopTrace();
  $('trace-form').onsubmit=e=>{
    e.preventDefault();if(!data)return;
    pause();
    const entry=charts.findIndex(c=>c.isEntry),index=entry<0?cur:entry;
    stage.querySelectorAll('.edge-active').forEach(e=>e.classList.remove('edge-active'));
    trace=data.advanced?{rows:[],error:'Advanced syntax is available for diagrams only.'}:FlowTrace.run(data.graph.functions,language,$('trace-input').value,index);
    $('playback').hidden=!trace.rows.length;
    $('trace-table').disabled=!trace.rows.length;
    $('trace-seek').max=Math.max(0,trace.rows.length-1);
    $('trace-values').replaceChildren();resetSelection();
    $('trace-output').textContent='';
    $('trace-error').textContent=trace.error?(trace.rows.length?'Trace stopped · ':'')+trace.error:'';
    $('trace').scrollTop=0;
    if(trace.rows.length){
      if(cur!==index)show(index);
      renderFrame(0);fit();
    }else{
      $('trace-message').textContent=trace.error?'':'No steps to show.';
      $('trace-stack').hidden=true;
    }
  };
  $('trace-input').oninput=()=>{
    if(!trace?.rows.length&&!trace?.error)return;
    $('trace-error').textContent='';$('trace-output').textContent='';
    pause();trace={rows:[]};resetSelection();
    stage.querySelectorAll('.edge-active').forEach(e=>e.classList.remove('edge-active'));
    $('trace-stack').hidden=true;$('playback').hidden=true;$('trace-values').replaceChildren();
    $('trace-table').disabled=true;$('trace-message').classList.remove('studio-error');
    $('trace-message').textContent='Run again to update.';
  };
  $('trace-next').onclick=()=>{pause();renderFrame(frame+1);};
  $('trace-prev').onclick=()=>{pause();renderFrame(frame-1);};
  $('trace-seek').oninput=e=>{pause();renderFrame(Number(e.target.value));};
  $('trace-play').onclick=()=>{
    if(clock){pause();return;}
    if(frame===trace.rows.length-1)renderFrame(0);
    $('trace-play').innerHTML=icon('pause');$('trace-play').setAttribute('aria-label','Pause trace');
    clock=setInterval(()=>renderFrame(frame+1),Number($('trace-speed').value));
  };
  $('trace-speed').onchange=()=>{
    if(clock){pause();$('trace-play').click();}
  };
  $('trace-table').onclick=()=>{
    pause();
    const root=openModal('Dry run table','table');
    if(trace.error)root.append(el('p','Partial trace · '+trace.error,'studio-error'));
    const wrap=el('div',undefined,'table-wrap'),table=el('table'),head=el('thead'),header=el('tr');
    const names=[...new Set(trace.rows.flatMap(row=>row.vars.map(([k])=>k)))];
    const columns=names.length<=8?names:null;
    for(const title of ['Step','Function','Line','Statement',...(columns||['Variables']),'Result'])header.append(el('th',title));
    head.append(header);table.append(head);
    const tbody=el('tbody'),lastValues=new Map();
    trace.rows.forEach((row,index)=>{
      const tr=el('tr'),step=el('td');
      if(frame===index)tr.className='current';
      const jump=action(String(index+1),()=>{modal.close();renderFrame(index);});
      jump.title='Go to step '+(index+1);
      step.append(jump);
      const fn=el('td',charts[row.index].name);
      fn.title=row.stack.join(' → ');
      tr.append(step,fn,el('td',row.line),el('td',row.statement));
      const scope=row.stack.join('/'),previous=lastValues.get(scope),values=new Map(row.vars);
      if(columns){
        for(const name of columns){
          const value=values.get(name),cell=el('td',values.has(name)?String(value??'—'):'');
          if(values.has(name)&&value==null)cell.title='Unassigned';
          if(value!==undefined&&previous?.get(name)!==value)cell.className='value-change';
          tr.append(cell);
        }
      }else{
        const cell=el('td');
        for(const [k,v] of row.vars)cell.append(el('div',k+' = '+(v??'—'),v!==undefined&&previous?.get(k)!==v?'value-change':''));
        tr.append(cell);
      }
      if(!row.edge&&row.statement==='RETURN')lastValues.delete(scope);else lastValues.set(scope,values);
      tr.append(el('td',row.note));
      tbody.append(tr);
    });
    table.append(tbody);wrap.append(table);root.append(wrap);
    if(trace.output)root.append(el('h3','Output'),el('pre',trace.output));
    const active=tbody.querySelector('.current');
    if(active)wrap.scrollTop=Math.max(0,active.offsetTop-tbody.offsetTop-wrap.clientHeight*.35);

  };
  for(const id of ['xp','pcb','page-nav','call-map'])$(id).addEventListener('click',()=>{if(trace)stopTrace();},true);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});

  $('snapshot-open').onclick=async()=>{
    const page=charts[cur];if(!page)return;
    const root=openModal('Read-only diagram link','link');
    root.append(el('p','Anyone with the link can see this diagram, including visible code, names and values.'));
    if(!window.CompressionStream||!/^https?:$/.test(location.protocol)){
      root.append(el('p','Open the hosted workspace in a modern browser to create links.'));return;
    }
    const message=el('p','Preparing snapshot…');root.append(message);
    try{
      // Strip hidden descriptions. Only the rendered SVG is shared, never the editor.
      const svg=DiagramExport.svg(page).replace(/<title>[\s\S]*?<\/title>/g,'').replace(/ data-call="[^"]*"/g,'');
      const blob=new Blob([svg]);
      if(blob.size>1500000)throw Error();
      const packed=await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
      if(page!==charts[cur]||modalOwner!=='link'||!modal.open)return;
      if(packed.byteLength>22500)throw Error();
      const url=new URL('view.html',location.href);
      url.hash=btoa(String.fromCharCode(...new Uint8Array(packed))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
      const input=el('input');input.readOnly=true;input.value=url.href;input.setAttribute('aria-label','Diagram link');
      message.textContent='The picture is stored in the link itself. Some apps shorten long links.';
      const copy=action('Copy link',async()=>{
        input.select();
        try{await navigator.clipboard.writeText(url.href);copy.textContent='Copied';}
        catch{message.textContent='The link is selected. Copy it with your keyboard.';}
      },'pri');
      const preview=el('a','Preview');preview.href=url.href;preview.target='_blank';preview.rel='noopener noreferrer';
      const tools=el('div',undefined,'studio-row');tools.append(copy,preview);root.append(input,tools);
    }catch{message.textContent='This diagram is too large for a reliable link. Export an SVG or PNG instead.';}
  };
  $('offline-open').onclick=()=>{
    const root=openModal('Offline access','offline');
    root.append(el('p','Sign-in, cloud files and PDF exports need an internet connection.'));
    const status=el('p',navigator.onLine?'Online':'Offline');
    root.append(status);
    if(!('serviceWorker' in navigator)||!/^https?:$/.test(location.protocol)){
      status.textContent='Offline access needs HTTPS or localhost in a supported browser.';return;
    }
    const enable=action('Save for offline use',async()=>{
      enable.disabled=true;status.textContent='Caching workspace files…';
      try{
        const registration=await navigator.serviceWorker.register('./offline-worker.js',{scope:'./',updateViaCache:'none'});
        await registration.update();
        await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(reject,20000))]);
        status.textContent='Ready offline. Bookmark this page or use Install app in your browser menu.';
        enable.textContent='Saved offline';
      }catch{status.textContent='Could not finish caching. Reconnect and try again.';enable.disabled=false;}
    },'pri');
    root.append(enable);
    if(navigator.serviceWorker.controller){
      status.textContent='Offline workspace installed on this device.';
      enable.textContent='Refresh offline copy';
    }
  };
  document.addEventListener('keydown',e=>{
    if(document.fullscreenElement!==pane||modal.open||trace||charts.length<2)return;
    if(e.key==='PageDown'||e.key==='PageUp'){
      e.preventDefault();show(Math.max(0,Math.min(charts.length-1,cur+(e.key==='PageDown'?1:-1))));
    }
  });
  document.addEventListener('fullscreenchange',()=>{
    pane.classList.toggle('presenting',document.fullscreenElement===pane);
    if(document.fullscreenElement===pane)pane.append(modal,$('diagram-settings'));
    else document.body.append(modal,$('diagram-settings'));
    fit();
  });
  status();
  return {invalidated,generated,pageChanged,documentChanged,saved,viewport};
})();
