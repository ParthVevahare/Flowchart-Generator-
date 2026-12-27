/* A deliberately small, bounded interpreter for the generator's semantic graph.
   No eval, browser API access, dynamic property lookup or source compilation. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.FlowTrace=api;
})(globalThis,()=>{
  'use strict';
  const limit=800;
  const fail=m=>{throw new Error(m);};
  function scalar(value){
    if(typeof value==='number'&&(!Number.isFinite(value)||Math.abs(value)>Number.MAX_SAFE_INTEGER))fail('Number outside the supported range.');
    if(typeof value==='string'&&value.length>1024)fail('Text exceeds the simulator limit.');
    return value;
  }
  // Bounded lists only. Even a tiny program can otherwise double a nested
  // list on every iteration, or append a list to itself.
  function bounded(value){
    let budget=1200,characters=0;
    function visit(v,d){
      if(--budget<0||d>12)fail('List size or nesting limit reached.');
      if(Array.isArray(v)){
        if(v.length>256)fail('List exceeds 256 items.');
        for(const item of v)visit(item,d+1);
      }else if(typeof v==='string'){
        characters+=v.length;
        if(characters>8000)fail('List text is too large.');
      }
    }
    visit(value,0);return value;
  }
  function truth(v){return Array.isArray(v)?v.length!==0:v instanceof DecimalValue?!!v.number:!!v;}
  function display(v,quoted=false){
    if(typeof v==='boolean')return v?'True':'False';
    if(Array.isArray(v))return '['+v.map(x=>display(x,true)).join(', ')+']';
    if(typeof v==='string'&&quoted)return "'"+v.replaceAll('\\','\\\\').replaceAll("'","\\'")+"'";
    return String(v);
  }
  function sequence(v){
    if(Array.isArray(v)||typeof v==='string')return v;
    fail('Expected a list or text.');
  }
  function offset(v,k){
    sequence(v);
    if(!Number.isSafeInteger(k)||k>=v.length||k< -v.length)fail('List index out of range.');
    return k<0?k+v.length:k;
  }
  function method(v,name,args){
    if(typeof v==='string'){
      if(name==='lower'&&!args.length)return scalar(v.toLowerCase());
      if(name==='upper'&&!args.length)return scalar(v.toUpperCase());
      if(name==='isalnum'&&!args.length)return /^[\p{L}\p{N}]+$/u.test(v);
      if(name==='isspace'&&!args.length)return /^\s+$/.test(v);
      if(name==='split'&&!args.length)return bounded(v.trim()?v.trim().split(/\s+/):[]);
      if(name==='join'&&args.length===1&&Array.isArray(args[0])&&args[0].every(x=>typeof x==='string'))return scalar(args[0].join(v));
      if(name==='count'&&args.length===1&&typeof args[0]==='string')return args[0]?v.split(args[0]).length-1:v.length+1;
    }
    if(Array.isArray(v)){
      if(name==='count'&&args.length===1)return v.filter(x=>x===args[0]).length;
      if(name==='append'&&args.length===1){v.push(args[0]);bounded(v);return;}
      if(name==='pop'&&args.length<=1)return v.splice(offset(v,args[0]??-1),1)[0];
    }
    fail('Unsupported method '+name+'.');
  }
  // Python true division keeps the decimal type even for exact quotients.
  class DecimalValue{
    constructor(value){this.number=scalar(value);}
    valueOf(){return this.number;}
    toString(){return Number.isInteger(this.number)?this.number.toFixed(1):String(this.number);}
  }
  function numeric(v){
    if(v instanceof DecimalValue)return v.number;
    if(typeof v!=='number')fail('Expected a number.');
    return v;
  }

  // References point only into the interpreter's local maps and bounded arrays.
  class Reference {
    constructor(name,store,index=0){
      this.name=name;this.store=store;this.index=index;
      const length=Array.isArray(store)?store.length:1;
      if(!Number.isSafeInteger(index)||index<0||index>=length)
        fail(name+'['+index+'] is outside the valid range 0–'+(length-1)+'.');
    }
    at(delta){return new Reference(this.name,this.store,this.index+numeric(delta));}
    get target(){return Array.isArray(this.store)?this.name+'['+this.index+']':this.name;}
    peek(){return Array.isArray(this.store)?this.store[this.index]:this.store.get(this.name);}
    read(){
      const v=this.peek();
      if(v===undefined)fail('No value for '+this.target+'.');
      return v;
    }
    write(v){
      if(!Number.isSafeInteger(v))fail('Expected an integer for '+this.target+'.');
      if(Array.isArray(this.store))this.store[this.index]=v;
      else this.store.set(this.name,v);
    }
    summary(){
      if(!Array.isArray(this.store))return '&'+this.name+' → '+(this.peek()??'—');
      const items=this.store.slice();
      while(items.length&&items.at(-1)===undefined)items.pop();
      return '['+items.map(x=>x??'—').join(', ')+']';
    }
  }
  function reference(v){
    if(!(v instanceof Reference))fail('Expected a pointer to an integer or array.');
    return v;
  }
  function tokens(text){
    if(text.length>2000)fail('Expression is too long to simulate.');
    const re=/\s*(?:(\d+(?:\.\d+)?)|([A-Za-z_]\w*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\*\*|\/\/|==|!=|<=|>=|&&|\|\||[()\[\].:,&+*\/%!<>-]))/y;
    let i=0;const out=[];
    text=text.trim();
    while(i<text.length){
      re.lastIndex=i;
      const m=re.exec(text);
      if(!m)fail('Unsupported expression near '+text.slice(i,i+25));
      out.push(m[1]||m[2]||m[3]||m[4]);i=re.lastIndex;
      if(out.length>180)fail('Expression has too many operations.');
    }
    return out;
  }
  function split(text){
    const parts=[];let depth=0,start=0,quote='';
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(quote){if(c==='\\')i++;else if(c===quote)quote='';}
      else if(c==='"'||c==="'")quote=c;
      else if(c==='('||c==='[')depth++;
      else if(c===')'||c===']')depth--;
      else if(!depth&&c===','){parts.push(text.slice(start,i).trim());start=i+1;}
    }
    if(text.trim())parts.push(text.slice(start).trim());
    return parts;
  }
  const precedence=new Map([['in',3],['not in',3],['or',1],['||',1],['and',2],['&&',2],['==',3],['!=',3],['<',4],['>',4],['<=',4],['>=',4],['+',5],['-',5],['*',6],['/',6],['//',6],['%',6],['**',8]]);
  function binary(op,a,b,lang){
    if(a instanceof Reference||b instanceof Reference){
      if(a instanceof Reference&&['+','-'].includes(op))return a.at(op==='+'?b:-numeric(b));
      fail('Unsupported pointer operation '+op+'.');
    }
    const decimal=a instanceof DecimalValue||b instanceof DecimalValue;
    if(decimal){
      if(op==='and')return truth(a)?b:a;
      if(op==='or')return truth(a)?a:b;
      const result=binary(op,a instanceof DecimalValue?a.number:a,b instanceof DecimalValue?b.number:b,lang);
      return typeof result==='number'?new DecimalValue(result):result;
    }
    if(lang==='python'){
      if(op==='in'||op==='not in')return sequence(b).includes(a)===(op==='in');
      if(op==='+'&&Array.isArray(a)&&Array.isArray(b))return bounded(a.concat(b));
      if(op==='*'&&(Array.isArray(a)||typeof a==='string')){
        if(!Number.isSafeInteger(b)||b>1024||b*a.length>1024)fail('Repetition limit reached.');
        return Array.isArray(a)?bounded(Array.from({length:Math.max(0,b)},()=>a).flat()):scalar(a.repeat(Math.max(0,b)));
      }
      if((op==='=='||op==='!=')&&Array.isArray(a))return (JSON.stringify(a)===JSON.stringify(b))===(op==='==');
    }
    switch(op){
      case 'and':return truth(a)?b:a;
      case 'or':return truth(a)?a:b;
      case '&&':return Boolean(a&&b);
      case '||':return Boolean(a||b);
      case '==':return a===b;
      case '!=':return a!==b;
      case '<':return a<b;
      case '<=':return a<=b;
      case '>':return a>b;
      case '>=':return a>=b;
      case '+':
        if(typeof a==='string'||typeof b==='string'){
          if(lang!=='java'&&typeof a!==typeof b)fail('Mixed text and number addition is unsupported.');
          return scalar(String(a)+String(b));
        }
    }
    numeric(a);numeric(b);
    if(['/', '%','//'].includes(op)&&!b)fail('Division by zero.');
    switch(op){
      case '+':return scalar(a+b);
      case '-':return scalar(a-b);
      case '*':return scalar(a*b);
      case '/':return lang==='python'?new DecimalValue(a/b):scalar(Math.trunc(a/b));
      case '//':return scalar(Math.floor(a/b));
      case '%':return lang==='python'?scalar(a-Math.floor(a/b)*b):a%b;
      case '**':return scalar(a**b);
      default:fail('Unsupported operator '+op);
    }
  }
  function evaluate(text,vars,call,lang){
    const list=tokens(text);let pos=0;
    function expect(t){if(list[pos++]!==t)fail('Expected '+t+' in expression.');}
    function argsUntil(end,active){
      const args=[];
      while(list[pos]!==end){
        args.push(expr(1,active));
        if(list[pos]!==',')break;
        pos++;
      }
      expect(end);return args;
    }
    function expr(min,active){
      const t=list[pos++];let v;
      if(!t)fail('Missing expression.');
      if(t==='['&&lang==='python'){v=bounded(argsUntil(']',active));}
      else if(t==='('){v=expr(1,active);expect(')');}
      else if(lang==='c'&&t==='&'){
        const name=list[pos++];
        if(active&&!vars.has(name))fail('Unknown variable '+name+'.');
        if(list[pos]==='['){
          pos++;const index=expr(1,active);expect(']');
          if(active)v=reference(vars.get(name)).at(index);
        }else if(active)v=new Reference(name,vars);
      }else if(lang==='c'&&t==='*'){
        const pointer=expr(7,active);
        if(active)v=reference(pointer).read();
      }
      else if(['!','not','-','+'].includes(t)){
        const a=expr(t==='not'?3:7,active);
        if(active){
          v=t==='-'?-numeric(a):t==='+'?numeric(a):!truth(a);
          if(a instanceof DecimalValue&&typeof v==='number')v=new DecimalValue(v);
        }
      }else if(/^\d/.test(t))v=lang==='python'&&t.includes('.')?new DecimalValue(Number(t)):scalar(Number(t));
      else if(/^["']/.test(t)){
        v=scalar(t.slice(1,-1).replace(/\\([nrt"'\\])/g,(_,c)=>({n:'\n',r:'\r',t:'\t'})[c]||c));
      }else if(['True','False','true','false'].includes(t))v=t.toLowerCase()==='true';
      else if(/^[A-Za-z_]/.test(t)){
        if(list[pos]==='('){
          pos++;const args=argsUntil(')',active);
          if(active)v=call(t,args);
        }else if(active){
          if(!vars.has(t)||vars.get(t)===undefined)fail('No value for '+t+'.');
          v=vars.get(t);
        }
      }else fail('Unsupported token '+t);
      if(lang==='c'&&list[pos]==='['){
        pos++;const index=expr(1,active);expect(']');
        if(active)v=reference(v).at(index).read();
      }
      while(lang==='python'&&(list[pos]==='['||list[pos]==='.')){
        if(list[pos++]==='.'){
          const name=list[pos++];expect('(');
          const args=argsUntil(')',active);
          if(active)v=method(v,name,args);
        }else{
          const start=list[pos]===':'?undefined:expr(1,active);
          if(list[pos]===':'){
            pos++;
            const end=[']',':'].includes(list[pos])?undefined:expr(1,active);
            let step=1;
            if(list[pos]===':'){pos++;if(list[pos]!==']')step=expr(1,active);}
            if(active){
              sequence(v);
              if(step===1)v=v.slice(start,end);
              else if(step===-1&&start===undefined&&end===undefined){
                const reversed=Array.from(v).reverse();
                v=typeof v==='string'?reversed.join(''):reversed;
              }else fail('Unsupported slice step.');
            }
          }else if(active)v=v[offset(v,start)];
          expect(']');
        }
      }
      if(list[pos]==='not'&&list[pos+1]==='in')list.splice(pos,2,'not in');
      while((precedence.get(list[pos])||0)>=min){
        const op=list[pos++],rank=precedence.get(op);
        const skip=((op==='&&'||op==='and')&&!truth(v))||((op==='||'||op==='or')&&truth(v));
        const rhs=expr(rank+(op==='**'?0:1),active&&!skip);
        if(active)v=skip?(op==='&&'||op==='||'?!!v:v):binary(op,v,rhs,lang);
        if(lang==='python'&&[3,4].includes(rank)&&[3,4].includes(precedence.get(list[pos])))fail('Chained comparisons are unsupported.');
      }
      return v;
    }
    const result=expr(1,true);
    if(pos!==list.length)fail('Unsupported expression near '+list[pos]+'.');
    return result;
  }
  function run(graphs,lang,input='',start=0){
    const rows=[],values=String(input).trim().split(/[\s,]+/).filter(Boolean);
    let current=null,steps=0,read=0,output='',snapshotSize=0;
    const compiled=new Map(),stack=[];
    function take(type='int',target=''){
      if(read>=values.length)fail('Missing input '+(read+1)+(target?' for '+target:'')+'. Add it and run again.');
      const raw=values[read++];
      if(type==='str')return scalar(raw);
      if(!/^-?\d+(\.\d+)?$/.test(raw))fail('Only numeric inputs are supported here.');
      if(type==='int'&&raw.includes('.'))fail('Expected a whole number.');
      return type==='float'?new DecimalValue(Number(raw)):scalar(Number(raw));
    }
    function execute(index,args,depth){
      if(depth>=24)fail('Call depth limit reached.');
      const graph=graphs[index],vars=new Map(),ranges=new Map();
      if(!graph)fail('No function selected.');
      const params=graph.isEntry?[]:split(graph.params||'').map(s=>s.match(/[A-Za-z_]\w*$/)?.[0]);
      if(!depth)args=params.map(()=>take());
      if(args.length!==params.length||params.includes(undefined))fail('Unsupported parameters in '+graph.name+'.');
      const declarations=split(graph.params||'');
      params.forEach((k,i)=>{
        if(lang==='c'&&declarations[i].includes('*')&&!(args[i] instanceof Reference))
          fail(graph.name+' needs a pointer for '+k+'. Call it from main().');
        vars.set(k,args[i]);
      });
      if(!compiled.has(graph)){
        const byId=new Map(graph.nodes.map(n=>[n.id,n])),out=new Map(graph.nodes.map(n=>[n.id,[]]));
        for(const e of graph.edges)out.get(e.source).push(e);
        compiled.set(graph,{byId,out});
      }
      const {byId,out}=compiled.get(graph);
      stack.push(graph.name);
      let id=graph.entry,returned;
      function call(name,args){
        const target=graphs.findIndex(g=>g.name===name);
        if(target>=0){
          const saved=current;
          const value=execute(target,args,depth+1);
          current=saved;
          return value;
        }
        if(args.length===1&&name==='len')return sequence(args[0]).length;
        if(args.length===1&&name==='sorted'&&Array.isArray(args[0]))return [...args[0]].sort((a,b)=>numeric(a)-numeric(b));
        if(args.length===1&&name==='abs')return Math.abs(numeric(args[0]));
        if(args.length===1&&name==='int')return scalar(Math.trunc(Number(args[0])));
        if(args.length===1&&name==='str')return scalar(display(args[0]));
        if((name==='max'||name==='min')&&args.length)return Math[name](...args.map(numeric));
        fail('Cannot simulate '+name+'().');
      }
      const value=s=>evaluate(s,vars,call,lang);
      function assign(text){
        let s=text.trim();
        if(/^Scanner\s+\w+\s*=\s*new Scanner\(System\.in\)$/.test(s))return;
        if(s.startsWith('Iterate over range(')){
          const a=split(s.slice(19,-1)).map(value);
          if(!a.length||a.length>3||!a.every(Number.isSafeInteger))fail('Expected an integer range.');
          const [begin,end,step=1]=a.length===1?[0,a[0]]:a;
          if(!step)fail('The range step cannot be zero.');
          ranges.set(current.line,{next:begin,end,step});return;
        }
        if(s.startsWith('Iterate over ')){
          const items=sequence(value(s.slice(13)));ranges.set(current.line,{next:0,items});return;
        }
        const item=s.match(/^(\w+) = next item of /);
        if(item){const r=ranges.get(current.line);if(!r)fail('Unsupported iterator.');if(r.items!==undefined)vars.set(item[1],r.items[r.next++]);
          else{vars.set(item[1],r.next);r.next=scalar(r.next+r.step);}return;}
        if(lang==='python'){
          const match=s.match(/^(.+?)\s*(\/\/=|\*\*=|\+=|-=|\*=|\/=|%=|=(?!=))\s*(.+)$/);
          if(match&&!s.match(/^\w+\s*\(/)){
            const targets=split(match[1]),op=match[2],items=split(match[3]).map(value);
            if(targets.length!==items.length)fail('Tuple assignment needs matching values.');
            targets.forEach((target,i)=>{
              const indexed=target.match(/^(\w+)\[(.+)\]$/);
              const rhs=op==='='?items[i]:binary(op.slice(0,-1),value(target),items[i],lang);
              if(indexed){
                const array=vars.get(indexed[1]);if(!Array.isArray(array))fail('Expected a list.');
                array[offset(array,value(indexed[2]))]=rhs;bounded(array);
              }else if(/^[a-zA-Z_]\w*$/.test(target))vars.set(target,rhs);
              else fail('Unsupported assignment target.');
            });
            return;
          }
          if(/^\w+\s*\.\s*(append|pop)\(/.test(s)){value(s);return;}
        }
        if(/^(?:float|double|long double)\b/.test(s))fail('Floating-point declarations are unsupported.');
        const declaration=/^(?:Declare\s+)?(?:(?:final|const|unsigned|signed|static)\s+)*(?:int|long|short|bool|boolean|String|string|char)\s+/;
        const declared=declaration.test(s);s=s.replace(declaration,'');
        for(const part of split(s)){
          if(lang==='c'){
            const array=declared&&part.match(/^(\w+)\s*\[\s*(.+?)\s*\]$/);
            if(array){
              const size=value(array[2]);
              if(!Number.isSafeInteger(size)||size<1||size>256)fail('Array length must be 1–256.');
              vars.set(array[1],new Reference(array[1],Array(size).fill(undefined)));
              continue;
            }
            const write=!declared&&part.match(/^(\*\s*.+?|\w+\s*\[.+\])\s*(\+=|-=|\*=|\/=|%=|=(?!=))\s*(.+)$/);
            if(write){
              const [,lhs,op,rhs]=write;
              const dest=reference(value(lhs.startsWith('*')?lhs.slice(1):'&'+lhs));
              const result=value(rhs);
              dest.write(op==='='?result:binary(op[0],dest.read(),result,lang));
              continue;
            }
          }
          if(declared&&/^\w+$/.test(part)){vars.set(part,undefined);continue;}
          const inc=part.match(/^(?:(\+\+|--)(\w+)|(\w+)(\+\+|--))$/);
          if(inc){const k=inc[2]||inc[3];vars.set(k,scalar(numeric(value(k))+((inc[1]||inc[4])==='++'?1:-1)));continue;}
          const m=part.match(/^([a-zA-Z_]\w*)\s*(\+=|-=|\*=|\/=|%=|=(?!=))\s*(.+)$/);
          if(m){
            const [,key,op,rhs]=m,v=value(rhs);
            if(v===undefined)fail('Missing return value for '+key+'.');
            vars.set(key,op==='='?v:binary(op[0],value(key),v,lang));
          }else if(/^\w+\s*\(/.test(part))value(part);
          else fail('Cannot simulate '+part.slice(0,60)+'.');
        }
        if(vars.size>60)fail('Too many variables to display.');
      }
      function print(n){
        const s=n.statements[0],fields=split(n.t.replace(/^Output:\s*/,''));
        const pyString=v=>display(v);
        if(s.pk==='print'){
          if(!s.pa?.length)return '\n';
          let sep=' ',end='\n';const parts=[];
          for(const t of fields){
            const option=t.match(/^(sep|end)\s*=\s*(.*)$/);
            if(!option)parts.push(pyString(value(t)));
            else{
              const v=value(option[2]);
              if(typeof v!=='string')fail('Text separator expected.');
              if(option[1]==='end')end=v;else sep=v;
            }
          }
          return parts.join(sep)+end;
        }
        const args=fields.map(t=>t==='endl'||t==='newline'?'\n':value(t));
        const name=s.pm||s.q?.find(t=>['printf','putchar','puts'].includes(t.t))?.t;
        if(name==='printf'){
          if(typeof args[0]!=='string')fail('Expected a literal print format.');
          let i=1;
          const result=args[0].replace(/%(?:\.(\d{1,2}))?([%disfcn]|.)|%$/g,(t,precision,type)=>{
            if(type==='%')return '%';
            if(type==='n'&&lang==='java')return '\n';
            if(!type||!'disfc'.includes(type))fail('Unsupported print format '+t+'.');
            if(i>=args.length)fail('Missing output argument.');
            const arg=args[i++];
            if(type==='f')return numeric(arg).toFixed(precision===undefined?6:Number(precision));
            if(type==='d'||type==='i')return String(Math.trunc(numeric(arg)));
            if(type==='c'&&typeof arg==='number')return String.fromCharCode(arg);
            return String(arg);
          });
          if(i!==args.length)fail('Unsupported output format.');
          return result;
        }
        if(name==='puts')return args.join('')+'\n';
        if(name==='putchar'&&typeof args[0]==='number')return String.fromCharCode(args[0]);
        return args.join('');
      }
      function record(n,statement,line,edge,note='',written=''){
        if(vars.size>60)fail('Too many variables to display.');
        const snapshot=Array.from(vars,([k,v])=>[k,v instanceof Reference?v.summary():Array.isArray(v)?display(bounded(v)):v instanceof DecimalValue?display(v):v]);
        snapshotSize+=JSON.stringify(snapshot).length+statement.length;
        if(snapshotSize>1500000)fail('Dry run table is too large.');
        rows.push({index,id:n.id,line,statement,vars:snapshot,edge:edge?.id,note,written,depth,stack:stack.slice()});
      }
      while(id){
        const n=byId.get(id);current=n;
        if(++steps>limit)fail('Stopped at '+limit+' nodes. Check loop conditions or use smaller inputs.');
        const edges=out.get(id);
        if(edges.some(e=>e.kind==='exception'||e.kind?.startsWith('finally')))fail('Exception handling is unsupported.');
        let edge=edges[0],note='',written='';
        switch(n.k){
          case 'term':case 'cnt':case 'brk':break;
          case 'p':case 'call':{
            const lines=n.t.split('\n');
            for(const [i,text] of lines.entries()){
              const line=n.statements[i]?.l||n.line;
              current={...n,line};
              assign(text);
              record(n,text,line,i===lines.length-1?edge:null);
            }
            id=edge?.target;
            continue;
          }
          case 'in':{
            for(const part of split(n.t.replace(/^Input:\s*/,''))){
              if(lang==='c'&&/^\w+\s*\[.+\]$/.test(part)){
                const dest=reference(value('&'+part));
                const v=take('int',dest.target);dest.write(v);note+=dest.target+' = '+v+' ';
                continue;
              }
              const match=part.match(/^(\w+)(?: \((?:int|float)\))?$/);
              if(!match)fail('Unsupported input target.');
              const s=n.statements[0];
              const type=s.pk==='read'?(s.pc||'str'):'int';
              if(!['int','float','str'].includes(type))fail('Unsupported input conversion.');
              const v=take(type,match[1]);vars.set(match[1],v);note+=match[1]+' = '+v+' ';
            }
            break;
          }
          case 'out':
            written=print(n);output+=written;
            if(output.length>8000)fail('Output limit reached.');
            note=written.trim();break;
          case 'ret':{
            const text=n.t.replace(/^return\b\s*/i,'');
            returned=text?value(text):undefined;note=returned===undefined?'Return':'Return '+returned;break;
          }
          case 'dec':{
            if(n.switch){
              const key=value(n.t.replace(/^switch\s*/,''));
              edge=edges.find(e=>e.label.startsWith('case ')&&value(e.label.slice(5))===key)||edges.find(e=>['default','no match'].includes(e.label));
            }else{
              let yes;
              if(n.t.startsWith('Items left in ')){
                const r=ranges.get(n.line);if(!r)fail('Unsupported iterator.');
                yes=r.items!==undefined?r.next<r.items.length:r.step>0?r.next<r.end:r.next>r.end;
              }else yes=truth(value(n.t));
              edge=edges.find(e=>e.label===(yes?'Yes':'No'));
            }
            if(!edge)fail('Cannot resolve this branch.');
            note=edge.label;break;
          }
          default:fail('Unsupported statement.');
        }
        record(n,n.t,n.line,edge,note,written);
        id=edge?.target;
      }
      stack.pop();return returned;
    }
    try{
      const entry=graphs.findIndex(g=>g.isEntry);
      const result=execute(entry<0?start:entry,[],0);
      return {rows,result,output};
    }catch(err){
      return {rows,output,error:(stack.length?stack.join(' → ')+' · ':'')+(current?.line?'Line '+current.line+' · ':'')+(err instanceof RangeError?'Expression is too complex.':err.message)};
    }
  }
  return {run,limit};
});
