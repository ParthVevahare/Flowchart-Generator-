/* The fragment never goes to the server. Decode it into a passive image only.
   Do not inject shared markup into the document or open it as a top-level SVG. */
(async()=>{
  const message=document.getElementById('message'),image=document.getElementById('diagram'),zoom=document.getElementById('zoom');
  let objectUrl;
  try{
    const hash=location.hash.slice(1);
    if(!hash||hash.length>30000||!/^[a-zA-Z0-9_-]+$/.test(hash))throw Error();
    if(!window.DecompressionStream){message.textContent='Open this diagram in a browser with gzip support.';return;}
    const bytes=Uint8Array.from(atob(hash.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
    const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    let length=0;const parts=[];
    while(true){
      const {done,value}=await reader.read();if(done)break;
      length+=value.length;
      if(length>1500000){await reader.cancel();throw Error();}
      parts.push(value);
    }
    const svg=await new Blob(parts).text();
    if(!svg.startsWith('<svg ')||/<(?!\/?(?:svg|g|defs|marker|pattern|path|rect|polygon|text|tspan)\b)/i.test(svg)||
      /<[^>]*\s(?:on\w+|style|href|xlink:href)\s*=/i.test(svg))throw Error();
    objectUrl=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
    image.src=objectUrl;await image.decode();
    message.hidden=true;image.hidden=false;zoom.hidden=false;
    zoom.onclick=()=>{zoom.textContent=image.parentElement.classList.toggle('large')?'Fit diagram':'Actual size';};
  }catch{message.textContent='This diagram link is incomplete or unsupported. Ask for a new link or a PNG.';}
  finally{if(objectUrl)URL.revokeObjectURL(objectUrl);}
})();
