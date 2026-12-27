/* Visual edits never change a statement or a semantic edge. Positions are in
   diagram units. A move is committed only if every affected edge can be routed. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.DiagramEdit=api;
})(globalThis,()=>{
  'use strict';
  const point=(x,y)=>({x,y});
  const pad=(b,d)=>({x:b.x-d,y:b.y-d,width:b.width+d*2,height:b.height+d*2});
  const overlaps=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
  const segment=(a,b)=>({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)});
  function touches(points,box){
    return points.some((p,i)=>i&&overlaps(segment(p,points[i-1]),box));
  }
  function port(n,p){
    const sides=[[-1,0,n.x,n.y+n.height/2],[1,0,n.x+n.width,n.y+n.height/2],
      [0,-1,n.x+n.width/2,n.y],[0,1,n.x+n.width/2,n.y+n.height]];
    const distance=s=>Math.abs(s[2]-p.x)+Math.abs(s[3]-p.y);
    return sides.sort((a,b)=>distance(a)-distance(b))[0];
  }
  function endpoints(old,n,p){
    const [dx,dy]=port(old,p);
    const x=n.x+n.width*(1+dx)/2,y=n.y+n.height*(1+dy)/2;
    return [point(x,y),point(x+dx*15,y+dy*15)];
  }
  function simplify(points){
    const result=[];
    for(const c of points){
      const a=result.at(-2),b=result.at(-1);
      if(b&&b.x===c.x&&b.y===c.y)continue;
      if(a&&((a.x===b.x&&b.x===c.x)||(a.y===b.y&&b.y===c.y))){
        if((b.x-a.x)*(c.x-b.x)+(b.y-a.y)*(c.y-b.y)<0)return null;
        result.pop();
      }
      result.push(c);
    }
    return result;
  }
  function labelOn(points,label,boxes){
    const candidates=[];
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],len=Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
      for(const side of [-1,1]){
        const candidate={...label,x:(a.x+b.x-label.width)/2+(a.x===b.x?side*(label.width/2+4):0),
          y:(a.y+b.y-label.height)/2+(a.y===b.y?side*(label.height/2+4):0)};
        if(!boxes.some(box=>overlaps(box,candidate))&&!touches(points,candidate))candidates.push({candidate,len});
      }
    }
    return candidates.sort((a,b)=>b.len-a.len)[0]?.candidate;
  }
  function route(edge,old,updated,boxes,preview=false){
    const [a,s]=endpoints(old.get(edge.source),updated.get(edge.source),edge.points[0]);
    const [b,t]=endpoints(old.get(edge.target),updated.get(edge.target),edge.points.at(-1));
    const xs=new Set([(s.x+t.x)/2,s.x,t.x]),ys=new Set([(s.y+t.y)/2,s.y,t.y]);
    // Limit the search during a drag. The drop still checks every route.
    if(!preview||boxes.length<=40)for(const box of boxes){
      xs.add(box.x-8);xs.add(box.x+box.width+8);
      ys.add(box.y-8);ys.add(box.y+box.height+8);
    }
    let best;
    function attempt(mid){
      const path=simplify([a,s,...mid,t,b]);
      if(!path)return;
      const core=[s,...mid,t];
      if(boxes.some(box=>touches(core,box)))return;
      let score=path.length*16;
      for(let i=1;i<path.length;i++){
        const rect=segment(path[i-1],path[i]);
        score+=rect.width+rect.height;
      }
      if(best&&best.score<=score)return;
      const labelPosition=edge.labelPosition&&labelOn(path,edge.labelPosition,boxes);
      if(edge.labelPosition&&!labelPosition)return;
      best={score,points:path,labelPosition};
    }
    for(const x of xs)attempt([point(x,s.y),point(x,t.y)]);
    for(const y of ys)attempt([point(s.x,y),point(t.x,y)]);
    if(!best&&preview){
      // While crossing an obstacle keep both arrow ends attached.
      const points=[a,s,point((s.x+t.x)/2,s.y),point((s.x+t.x)/2,t.y),t,b];
      return {...edge,points,labelPosition:edge.labelPosition&&labelOn(points,edge.labelPosition,[])};
    }
    if(!best)throw Error('No clear connector here. Try moving closer or to the other side.');
    return {...edge,points:best.points,labelPosition:best.labelPosition};
  }
  function previewDrag(layout,id){
    const old=new Map(layout.nodes.map(n=>[n.id,n])),updated=new Map(old);
    const node=old.get(id),fixed=[],connected=[];
    for(const edge of layout.edges)(edge.source===id||edge.target===id?connected:fixed).push(edge);
    const obstacles=layout.nodes.filter(n=>n!==node).map(n=>pad(n,5));
    for(const e of fixed)if(e.labelPosition)obstacles.push(pad(e.labelPosition,2));
    return (dx,dy)=>{
      const moved={...node,x:node.x+dx,y:node.y+dy};
      updated.set(id,moved);
      const boxes=[...obstacles,pad(moved,5)];
      return connected.map(e=>{
        const result=route(e,old,updated,boxes,true);
        if(result.labelPosition)boxes.push(pad(result.labelPosition,2));
        return result;
      });
    };
  }
  function move(layout,id,dx,dy){
    if(!Number.isFinite(dx)||!Number.isFinite(dy)||Math.max(Math.abs(dx),Math.abs(dy))>20000)throw Error('Move closer to the diagram.');
    const old=new Map(layout.nodes.map(n=>[n.id,n])),before=old.get(id);
    if(!before)throw Error('Select a node first.');
    const moved={...before,x:before.x+dx,y:before.y+dy};
    const nodes=layout.nodes.map(n=>n.id===id?moved:n);
    const updated=new Map(nodes.map(n=>[n.id,n]));
    const box=pad(moved,6),fixed=layout.edges.filter(e=>e.source!==id&&e.target!==id);
    if(nodes.some(n=>n.id!==id&&overlaps(box,n))||
       fixed.some(e=>touches(e.points,box)||(e.labelPosition&&overlaps(box,e.labelPosition))))
      throw Error('Leave space around other shapes, labels and arrows.');
    const obstacles=nodes.map(n=>pad(n,5));
    for(const edge of fixed)if(edge.labelPosition)obstacles.push(pad(edge.labelPosition,2));
    const edges=layout.edges.map(e=>{
      if(e.source!==id&&e.target!==id)return e;
      const result=route(e,old,updated,obstacles);
      if(result.labelPosition)obstacles.push(pad(result.labelPosition,2));
      return result;
    });
    const bounds=[...nodes];
    for(const e of edges){
      if(e.labelPosition)bounds.push(e.labelPosition);
      for(const p of e.points)bounds.push({...p,width:0,height:0});
    }
    const left=Math.min(...bounds.map(b=>b.x))-24,top=Math.min(...bounds.map(b=>b.y))-20;
    const width=Math.max(...bounds.map(b=>b.x+b.width))+24-left;
    const height=Math.max(...bounds.map(b=>b.y+b.height))+20-top;
    const shift=b=>({...b,x:b.x-left,y:b.y-top});
    return {...layout,width,height,panelW:Math.max(280,width+24),panelH:height+72,
      nodes:nodes.map(shift),edges:edges.map(e=>({...e,points:e.points.map(shift),labelPosition:e.labelPosition&&shift(e.labelPosition)}))};
  }
  return {move,previewDrag};
});
