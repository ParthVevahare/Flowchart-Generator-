/* Statement AST -> control-flow graph. Coordinates never determine execution. */
(function(root,factory){
  const settings=typeof module==='object'&&module.exports?require('./diagram-settings.js'):root.DiagramSettings;
  const api=factory(settings);
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.FlowGraph=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(Settings){
  'use strict';
  const calls=(tokens,language)=>[...new Set((tokens||[]).filter((t,i,a)=>
    /^[A-Za-z_]\w*$/.test(t.t)&&a[i+1]?.t==='('&&a[i-1]?.t!=='new'&&
    !(language==='c'&&(t.indirectCall||['.','->'].includes(a[i-1]?.t))))
    .map(t=>t.t))];
  // Only fold literal predicates. Evaluating arbitrary source would be unsafe
  // and could erase side effects or paths dependent on runtime state.
  function truth(text,language){
    const t=text.trim();
    if(t==='1'||t===(language==='python'?'True':'true'))return true;
    if(t==='0'||t===(language==='python'?'False':'false'))return false;
    return null;
  }
  function group(body){
    const out=[];
    for(const s of body){
      const prev=out[out.length-1];
      const simple=s.k==='p'&&!s.directCalls?.length&&!calls(s.q).length;
      if(simple&&prev?.k==='p'&&prev.grouped&&prev.statements.length<3&&(prev.t.length+s.t.length)<100){
        prev.t+='\n'+s.t;prev.statements.push(s);
      }else out.push({...s,grouped:simple,statements:[s]});
    }
    return out;
  }
  function buildFunction(f,program,isEntry,names,options){
    let serial=0;const nodes=[],edges=[];
    const add=(k,t,s={})=>{
      if(serial>=5000)throw {m:'Control flow exceeds the 5000-node diagram limit.',l:s.l||f.l||1};
      const n={id:'n'+serial++,k,t,line:s.l||f.l||1,calls:s.directCalls||calls(s.q||s.ct,program.lang),statements:s.statements||[s]};
      if(k==='p'&&n.calls.some(n=>names.has(n)))n.k='call';
      nodes.push(n);return n.id;
    };
    const edge=(source,target,label='',kind='flow')=>{
      while(typeof target==='function')target=target();
      if(!target)throw new Error('Missing control-flow destination');
      edges.push({id:'e'+edges.length,source,target,label,kind});
    };
    const exit=add('term',isEntry?'STOP':'RETURN');
    let exceptional;
    function exceptionExit(){return exceptional ||= add('term','PROPAGATE EXCEPTION');}
    function decision(s){const id=add('dec',s.c,s),n=nodes[nodes.length-1];n.predicate=truth(s.c,program.lang);return id;}
    function branch(id,s,yes,no,kind='flow'){
      const v=truth(s.c,program.lang);
      if(v!==false)edge(id,yes,'Yes',kind);
      if(v!==true)edge(id,no,'No');
    }
    function sequence(body,after,ctx){
      function mayRaise(id){
        if(ctx.exceptionTo)edge(id,ctx.exceptionTo,'exception','exception');
        return id;
      }
      const list=options.optimizeCommon&&!ctx.exceptionTo?group(body):body;let next=after;
      for(let i=list.length-1;i>=0;i--){const s=list[i];
        if(s.k==='if'){
          const id=mayRaise(decision(s)),yes=sequence(s.y,next,ctx),no=s.e?sequence(s.e,next,ctx):next;
          branch(id,s,yes,no);next=id;
        }else if(['for','while','do'].includes(s.k)){
          const id=mayRaise(decision(s));
          let update=id;
          if(s.k==='for'&&s.s){update=add('p',s.s,{l:s.l,q:s.stt});mayRaise(update);edge(update,id,'','back');}
          const body=sequence(s.b,update,{...ctx,breakTo:next,continueTo:update});
          // A do-loop enters its body before reaching its predicate.
          branch(id,s,body,s.otherwise?.length?sequence(s.otherwise,next,ctx):next,'loop');
          if(s.k==='do')next=body;
          else{
            next=id;
            const init=s.i||(s.rf?'Iterate over '+s.rf[1]:null);
            if(init){const start=add('p',init,{l:s.l,q:s.it||s.rft?.[1]});mayRaise(start);edge(start,id);next=start;}
          }
        }else if(s.k==='throw'){
          const id=add('brk',s.t,s);
          edge(id,ctx.exceptionTo||exceptionExit(),'','exception');next=id;
        }else if(s.k==='try'){
          // Build a cleanup path only when its continuation is used. A transfer
          // inside finally supersedes the pending one via the outer context.
          const memo=new Map();
          function through(target,primary=false){
            if((!s.resource&&!s.cleanup.length)||!target)return target;
            if(s.resource && primary){
              let close;
              return ()=>{
                if(close)return close;
                close=add('p','Close '+s.resource+' if non-null',s);
                const suppress=add('p','Suppress close failure on the pending exception',s);
                edge(close,suppress,'exception','exception');edge(suppress,target);edge(close,target);
                return close;
              };
            }
            return ()=>{
              if(!memo.has(target)){
                if(s.resource){
                  const close=add('p','Close '+s.resource+' if non-null',s);
                  edge(close,ctx.exceptionTo||exceptionExit(),'exception','exception');edge(close,target);
                  memo.set(target,close);
                }else memo.set(target,sequence(s.cleanup,target,ctx));
              }
              return memo.get(target);
            };
          }
          const done=through(next);
          const outer={...ctx,returnTo:through(ctx.returnTo||exit),breakTo:through(ctx.breakTo),
            continueTo:through(ctx.continueTo),yieldTo:through(ctx.yieldTo),exceptionTo:through(ctx.exceptionTo||exceptionExit(),true)};
          let handler=outer.exceptionTo;
          for(const h of [...s.handlers].reverse()){
            const target=sequence(h.b,done,outer);
            if(h.all){handler=target;continue;}
            const match={c:'Exception matches '+h.lab+'?',l:s.l};
            const id=decision(match);branch(id,match,target,handler);handler=id;
          }
          const success=sequence(s.otherwise,done,outer);
          next=sequence(s.b,success,{...outer,exceptionTo:handler});
        }else if(s.k==='sw'){
          const id=add('dec','switch ('+s.c+')',s);nodes[nodes.length-1].switch=true;mayRaise(id);
          const targets=[];let fallthrough=next;
          for(let j=s.cs.length-1;j>=0;j--){
            fallthrough=sequence(s.cs[j].b,s.cs[j].arrow?next:fallthrough,{...ctx,breakTo:next,yieldTo:next});
            targets[j]=fallthrough;
          }
          s.cs.forEach((c,j)=>edge(id,targets[j],c.lab));
          if(!s.cs.some(c=>c.d))edge(id,next,'no match');
          next=id;
        }else{
          const k=s.k==='switchValue'?'p':s.k;
          const id=add(k,s.t||(k==='brk'?'break':k==='cnt'?'continue':''),s);
          if(!['brk','cnt'].includes(k))mayRaise(id);
          if(k==='ret')edge(id,ctx.returnTo||exit,'',typeof ctx.returnTo==='function'?'finally-return':'return');
          else if(s.k==='switchValue')edge(id,ctx.yieldTo,'','yield');
          else if(k==='brk')edge(id,ctx.breakTo,'','break');
          else if(k==='cnt')edge(id,ctx.continueTo,'','continue');
          else edge(id,next);
          next=id;
        }
      }
      return next;
    }
    const globals=isEntry?(program.glob||[]).map((t,i)=>({k:'p',t:'(global) '+t,q:program.globq[i]})):[];
    const first=sequence(globals.concat(f.body),exit,{});
    const entry=add('term',isEntry?'START':'ENTER '+f.name+'()');edge(entry,first);
    const reachable=new Set(),todo=[entry],outgoing=new Map();
    edges.forEach(e=>{if(!outgoing.has(e.source))outgoing.set(e.source,[]);outgoing.get(e.source).push(e.target);});
    while(todo.length){const id=todo.pop();if(reachable.has(id))continue;reachable.add(id);todo.push(...(outgoing.get(id)||[]));}
    const graph={name:f.name,...(f.initialization?{initialization:true}:{}),heading:f.disp||f.name+'('+f.params+')',isEntry,entry,exit:reachable.has(exit)?exit:null,
      nodes:nodes.filter(n=>reachable.has(n.id)).reverse(),edges:edges.filter(e=>reachable.has(e.source))};
    validate(graph);return graph;
  }
  function validate(graph){
    const ids=new Set(graph.nodes.map(n=>n.id));
    if(ids.size!==graph.nodes.length||!ids.has(graph.entry))throw new Error('Invalid graph node identity or entry');
    const out=new Map(graph.nodes.map(n=>[n.id,[]]));
    for(const e of graph.edges){
      if(!ids.has(e.source)||!ids.has(e.target))throw new Error('Invalid edge source or destination target');
      out.get(e.source).push(e);
    }
    for(const n of graph.nodes){
      const es=out.get(n.id).filter(e=>e.label!=='exception');
      if(n.id===graph.exit||n.k==='term'&&n.t==='PROPAGATE EXCEPTION'){if(es.length)throw new Error('Terminal exit must not have a successor');continue;}
      if(n.k==='dec'){
        if(!n.switch){
          const labels=es.map(e=>e.label).sort().join(',');
          const expected=n.predicate===true?'Yes':n.predicate===false?'No':'No,Yes';
          if(labels!==expected)throw new Error('Decision outcomes do not match predicate');
        }else if(!es.length)throw new Error('Switch has no destinations');
      }else if(es.length!==1)throw new Error('Statement must have exactly one successor');
      if(n.k==='ret'&&es[0]?.kind!=='finally-return'&&es[0]?.target!==graph.exit)throw new Error('Return must target the function exit');
    }
    const seen=new Set(),todo=[graph.entry];
    while(todo.length){const id=todo.pop();if(seen.has(id))continue;seen.add(id);todo.push(...out.get(id).map(e=>e.target));}
    if(seen.size!==ids.size)throw new Error('Graph contains unreachable nodes');
    return graph;
  }
  function build(program,preferences){
    const options=Settings.normalize(preferences);
    const fns=program.fns,names=new Set(fns.map(f=>f.name));
    const entry=fns.find(f=>f.script)||(program.lang!=='python'&&fns.find(f=>f.entry||f.name==='main'))||null;
    const ordered=entry?[entry,...fns.filter(f=>f!==entry)]:fns;
    return{entry:entry?.name||null,functions:ordered.map(f=>buildFunction(f,program,f===entry,names,options))};
  }
  // Use the same font budget for wrapping and sizing, including wide glyphs.
  function advance(c,hand){
    if(c.codePointAt(0)>127)return 1.1;
    return hand?(/[MW@%#&]/.test(c)?1.2:.79):.65;
  }
  function wrap(text,budget,hand){
    const lines=[];
    for(const row of text.split('\n')){
      const chars=Array.from(row);
      if(!chars.length)lines.push('');
      for(let start=0;start<chars.length;){
        let end=start,width=0,cut=0;
        while(end<chars.length&&width+advance(chars[end],hand)<=budget+.001){
          const c=chars[end++];
          width+=advance(c,hand);
          // Prefer argument and expression boundaries over splitting identifiers.
          if(width>=budget*.42&&(/[ ,;]/.test(c)||/[+*/=|&-]/.test(c)&&!/[=|&+>-]/.test(chars[end]||'')))cut=end;
        }
        if(end<chars.length&&cut)end=cut;
        lines.push(chars.slice(start,end).join('').trimEnd());
        start=end;
      }
    }
    return lines;
  }
  function geometry(n,options){
    const decision=n.k==='dec',io=n.k==='in'||n.k==='out',fontSize=options.fontSize,hand=options.theme==='handwritten';
    const lineHeight=(hand?22:17)*fontSize/12.5,scale=fontSize/12.5;
    const lines=wrap(n.t,Math.max(12,Math.floor((decision?21:34)*options.widthScale))*.65,hand);
    const textWidth=Math.max(...lines.map(l=>Array.from(l).reduce((w,c)=>w+advance(c,hand),0)))*fontSize;
    return{...n,lines,fontSize,lineHeight,
      width:decision?Math.max(172*options.widthScale,textWidth*2+36*scale):Math.max(130*options.widthScale,textWidth+(io?64:40)*scale),
      height:decision?Math.max(90*options.heightScale,lines.length*lineHeight*2+34*scale):Math.max(44*options.heightScale,lines.length*lineHeight+28*scale)};
  }
  // Only fold a verified linear path. Each column reads top-to-bottom.
  // The connector back to the top runs in a dedicated gutter.
  function columns(graph,nodes,outgoing,gap){
    if(nodes.length<12||graph.edges.length!==nodes.length-1||
       nodes.some(n=>n.k==='dec')||graph.edges.some(e=>e.label))return;
    const byId=new Map(nodes.map(n=>[n.id,n])),order=[];
    for(let id=graph.entry;id;){
      const edges=outgoing.get(id);
      if(edges.length>1||order.length>=nodes.length)return;
      order.push(byId.get(id));id=edges[0]?.target;
    }
    if(order.length!==nodes.length)return;
    const gutter=52,margin=26;
    const total=order.reduce((sum,n)=>sum+n.height+gap,0);
    const widest=Math.max(...nodes.map(n=>n.width));
    const count=Math.min(8,Math.floor(nodes.length/5),Math.round(Math.sqrt(total/(1.35*(widest+gutter)))));
    if(count<2)return;
    const gutters=new Map();
    let x=margin,height=0,index=0,remaining=total;
    for(let col=0;col<count;col++){
      const target=remaining/(count-col),group=[];
      let used=0;
      while(index<order.length-(count-col-1)){
        const next=order[index],size=next.height+gap;
        if(group.length&&col<count-1&&used+size/2>target)break;
        group.push(next);used+=size;index++;
      }
      remaining-=used;
      const width=Math.max(...group.map(n=>n.width));
      let y=margin;
      for(const n of group){n.x=x+(width-n.width)/2;n.y=y;y+=n.height+gap;}
      gutters.set(group.at(-1).id,x+width+gutter/2);
      height=Math.max(height,y-gap+margin);
      x+=width+gutter;
    }
    const edges=graph.edges.map(e=>{
      const a=byId.get(e.source),b=byId.get(e.target);
      const start={x:a.x+a.width/2,y:a.y+a.height},end={x:b.x+b.width/2,y:b.y};
      const points=[start];
      if(end.y<start.y){
        const mid=gutters.get(a.id);
        points.push({x:start.x,y:start.y+17},{x:mid,y:start.y+17},{x:mid,y:9},{x:end.x,y:9});
      }
      return {...e,feedback:false,points:[...points,end]};
    });
    return {...graph,nodes,edges,width:x-gutter+margin,height};
  }
  // Count interior crossings, excluding branches sharing a junction.
  function crossings(layout){
    const horizontal=[],vertical=[];
    for(const edge of layout.edges){
      const s=edge.sections[0],pts=[s.startPoint,...(s.bendPoints||[]),s.endPoint];
      for(let i=1;i<pts.length;i++){
        const a=pts[i-1],b=pts[i];
        (a.y===b.y?horizontal:vertical).push({a,b,edge});
      }
    }
    let count=0;
    for(const h of horizontal)for(const v of vertical){
      if(h.edge===v.edge)continue;
      if(v.a.x>Math.min(h.a.x,h.b.x)&&v.a.x<Math.max(h.a.x,h.b.x)&&
         h.a.y>Math.min(v.a.y,v.b.y)&&h.a.y<Math.max(v.a.y,v.b.y))count++;
    }
    return count;
  }
  let engine;
  async function layout(graph,preferences){
    validate(graph);
    const options=Settings.normalize(preferences);
    const ports={DOWN:{forward:'s',incoming:'n',branch:'e',back:'w'},UP:{forward:'n',incoming:'s',branch:'e',back:'w'},RIGHT:{forward:'e',incoming:'w',branch:'s',back:'n'},LEFT:{forward:'w',incoming:'e',branch:'s',back:'n'}}[options.direction];
    if(!engine){
      const ELKClass=typeof module==='object'&&module.exports?require('./vendor/elk.bundled.js'):globalThis.ELK;
      if(!ELKClass)throw new Error('The automatic layout engine could not load. Reload and try again.');
      engine=new ELKClass();
    }
    const nodes=graph.nodes.map(n=>geometry(n,options)),byId=new Map(nodes.map(n=>[n.id,n]));
    const outgoing=new Map(nodes.map(n=>[n.id,[]]));
    for(const e of graph.edges)outgoing.get(e.source).push(e);
    const gap=options.compact?22:nodes.length>=12?27:34;
    if(options.foldLong&&options.direction==='DOWN'){
      const folded=columns(graph,nodes,outgoing,gap);
      if(folded)return folded;
    }
    const active=new Set(),seen=new Set(),feedback=new Set();
    function visit(id){
      seen.add(id);active.add(id);
      for(const e of outgoing.get(id)){if(active.has(e.target))feedback.add(e.id);else if(!seen.has(e.target))visit(e.target);}
      active.delete(id);
    }
    visit(graph.entry);
    const children=nodes.map(n=>({id:n.id,width:n.width,height:n.height,
      layoutOptions:{'org.eclipse.elk.portConstraints':'FIXED_POS'},
      ports:[['n',n.width/2,0,'NORTH'],['s',n.width/2,n.height,'SOUTH'],['e',n.width,n.height/2,'EAST'],['w',0,n.height/2,'WEST']].map(([side,x,y,cardinal])=>({id:n.id+'_'+side,x,y,width:0,height:0,layoutOptions:{'org.eclipse.elk.port.side':cardinal}}))}));
    const edges=graph.edges.map(e=>{
      const back=feedback.has(e.id),n=byId.get(e.source);
      const from=back?ports.back:n.k==='dec'&&e.label==='No'?ports.branch:ports.forward;
      const label=Settings.displayLabel(e,options),labelSize=Math.max(10.5,options.fontSize*.84);
      // Reverse only the layout representation of DFS feedback edges. This
      // gives ELK an acyclic forward graph, keeping the entry above the body.
      // Reverse the routed points again below; semantic edges never change.
      return{id:e.id,sources:[back?e.target+'_'+(e.source===e.target?ports.incoming:ports.back):e.source+'_'+from],targets:[back?e.source+'_'+ports.back:e.target+'_'+ports.incoming],
        ...(label?{labels:[{id:e.id+'_label',text:label,width:Math.max(32,Array.from(label).length*labelSize+16),height:labelSize+12}]}:{})};
    });
    const layoutOptions={
      'elk.algorithm':'layered','elk.direction':options.direction,'elk.edgeRouting':'ORTHOGONAL',
      'elk.padding':'[top=20,left=24,bottom=20,right=24]',
      'elk.spacing.nodeNode':String(options.compact?22:32),'elk.layered.spacing.nodeNodeBetweenLayers':String(gap),
      'elk.spacing.edgeNode':'16','elk.spacing.edgeEdge':'12',
      'elk.layered.spacing.edgeNodeBetweenLayers':'14',
      'elk.layered.spacing.edgeEdgeBetweenLayers':'12',
      'elk.layered.crossingMinimization.strategy':'LAYER_SWEEP',
      'elk.layered.considerModelOrder.strategy':'NODES_AND_EDGES',
      'elk.layered.nodePlacement.bk.fixedAlignment':'BALANCED',
      'elk.layered.crossingMinimization.forceNodeModelOrder':String(nodes.some(n=>n.switch)),
      'elk.randomSeed':'7'
    };
    // ELK can attach coordinates to its input. Keep candidate routes independent.
    const route=opts=>engine.layout({id:'root',layoutOptions:opts,
      children:children.map(node=>({...node,ports:node.ports.map(port=>({...port}))})),
      edges:edges.map(edge=>({...edge,...(edge.labels?{labels:edge.labels.map(l=>({...l}))}:{})}))});
    let result=await route(layoutOptions);
    // Bound the extra layout pass to small, genuinely crossed diagrams.
    if(edges.length<=100&&nodes.some(n=>n.k==='dec')){
      const before=crossings(result);
      if(before){
        const alternative=await route({...layoutOptions,
          'elk.layered.considerModelOrder.strategy':'NONE',
          'elk.layered.crossingMinimization.greedySwitch.type':'TWO_SIDED',
          'elk.layered.thoroughness':'12','elk.randomSeed':'23'});
        if(crossings(alternative)<before)result=alternative;
      }
    }
    const placed=result.children.map(n=>({...byId.get(n.id),x:n.x,y:n.y}));
    const routed=result.edges.map((e,i)=>{
      const s=e.sections?.[0];if(!s)throw new Error('Layout engine did not route an execution path');
      // Remove subpixel floating-point noise from orthogonal segments.
      const points=[s.startPoint,...(s.bendPoints||[]),s.endPoint].map(({x,y})=>({
        x:Math.round(x*1e6)/1e6,y:Math.round(y*1e6)/1e6
      }));
      if(feedback.has(e.id))points.reverse();
      return{...graph.edges[i],displayLabel:Settings.displayLabel(graph.edges[i],options),feedback:feedback.has(e.id),points,labelPosition:e.labels?.[0]};
    });
    return{...graph,width:result.width,height:result.height,nodes:placed,edges:routed};
  }
  function diagramFrame(width,height){
    const margin=24;
    return{width:Math.ceil(width)+2*margin,height:Math.ceil(height)+2*margin,scale:1,x:margin,y:margin};
  }
  return{build,validate,calls,layout,diagramFrame,settings:Settings};
});


