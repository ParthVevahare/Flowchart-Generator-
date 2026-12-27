const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const FlowGraph=require('../flowchart.js'),Trace=require('../flow-trace.js'),Edit=require('../diagram-edit.js');
const ctx=vm.createContext({console,FlowGraph});
for(const file of ['vendor/advanced.js','syntax.js'])vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),ctx);
const app=[...fs.readFileSync(path.join(root,'index.html'),'utf8').matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('function parseC('));
vm.runInContext(app.slice(0,app.indexOf('/* ---------- app ---------- */'))+'\nglobalThis.api={parse,EX,detect};',ctx);
function graphs(source,lang){
 const program=ctx.api.parse(source,lang);
 return FlowGraph.build(program).functions.map(g=>({...g,params:program.fns.find(f=>f.name===g.name).params}));
}
const run=(src,lang='c',input='')=>Trace.run(graphs(src,lang),lang,input);
test('all built-in examples trace real branch decisions, variables and output',()=>{
 const expected=['Evens: 5, Odds: 5','POSITIVE','0','Total: 10','Primes up to 10 : 4','Evens: 5, Odds: 5'];
 for(const [index,src] of ctx.api.EX.entries()){
  const result=run(src,ctx.api.detect(src),'10');
  assert.equal(result.error,undefined);
  assert.ok(result.output.trim().endsWith(expected[index]),result.output);
  assert.equal(result.rows.at(-1).statement,'STOP');
 }
});
test('integer division, negative modulo and short circuiting follow language',()=>{
 assert.equal(run('int main(){return -5/2;}').result,-2);
 assert.equal(run('int main(){int x=0;if(x!=0 && 10/x>0)return 0;return 1;}').result,1);
 assert.equal(run('print(-5 % 2, -5 // 2)','python').output,'1 -3\n');
});
test('recursive calls retain frame locals, caller identity and correct results',()=>{
 const result=run('int fact(int n){if(n<=1)return 1;return n*fact(n-1);} int main(){int a=fact(5);printf("%d",a);return 0;}');
 assert.equal(result.output,'120');
 assert.equal(result.rows.filter(r=>r.index===1&&r.statement.startsWith('ENTER')).length,5);
 assert.equal(result.rows.at(-1).stack.join(','),'main');
 assert.equal(Object.fromEntries(result.rows.at(-1).vars).a,120);
});
test('raw Python input stays text, integers convert and print options work',()=>{
 assert.equal(run('x=input()\ny=input()\nprint(x+y)','python','4,5').output,'45\n');
 assert.equal(run('x=int(input())\ny=int(input())\nprint(x+y, end="!")','python','4,5').output,'9!');
 assert.equal(run('print("first","second",sep=" | ")','python').output,'first | second\n');
 assert.match(run('x=int(input())','python','1.5').error,/whole number/);
});
test('grouped statements keep individual line numbers and value snapshots',()=>{
 const r=run('int main(){\n int a=1;\n a+=2;\n a*=4;\n return a;\n}');
 assert.equal(r.result,12);
 const grouped=r.rows.slice(1,4);
 assert.equal(new Set(grouped.map(r=>r.id)).size,1);
 assert.deepEqual(grouped.map(r=>r.line),[2,3,4]);
 assert.deepEqual(grouped.map(r=>Object.fromEntries(r.vars).a),[1,3,12]);
});
test('unsupported expressions, missing input, infinite loops and recursion stop visibly',()=>{
 assert.match(run('int main(){int x;scanf("%d",&x);return x;}').error,/input 1/);
 assert.match(run('int main(){return 1/0;}').error,/Division by zero/);
 assert.match(run('int main(){int x=unknown(1);return x;}').error,/Cannot simulate/);
 const loop=run('int main(){int n=0;while(1){n++;}}');
 assert.equal(loop.rows.length,Trace.limit);assert.match(loop.error,/Stopped/);
 assert.match(run('int forever(int n){return forever(n+1);} int main(){return forever(1);}').error,/depth/);
});
test('manual diagram movement preserves original models and routes orthogonally',async()=>{
 const [model]=graphs('int main(){int n=1;printf("%d",n);return 0;}','c');
 const g=await FlowGraph.layout(model),node=g.nodes.find(n=>n.k==='out');
 const before=JSON.stringify(g),moved=Edit.move(g,node.id,95,0);
 assert.equal(JSON.stringify(g),before);
 assert.deepEqual(g.edges.map(e=>[e.source,e.target]),moved.edges.map(e=>[e.source,e.target]));
 for(const edge of moved.edges){
  edge.points.forEach((p,i)=>{
   assert.ok(p.x>=0&&p.x<=moved.width&&p.y>=0&&p.y<=moved.height);
   if(i)assert.ok(p.x===edge.points[i-1].x||p.y===edge.points[i-1].y);
  });
 }
 const target=g.nodes[0];
 assert.throws(()=>Edit.move(g,node.id,target.x-node.x,target.y-node.y),/Leave space/);
});
test('all 100 Python walkthroughs reproduce both checked-in outputs',()=>{
 const {examples}=require('../scripts/walkthroughs.cjs');
 assert.equal(examples.length,100);
 for(const item of examples){
   const alternate=item.source.replace(/^[^\n]*/,item.alternate);
   for(const [source,expected] of [[item.source,item.output],[alternate,item.other]]){
     const result=run(source,'python');
     assert.equal(result.error,undefined,item.slug+' '+result.error);
     assert.equal(result.output.trim(),expected,item.slug);
   }
 }
});
test('container expansion is bounded and early values stay immutable',()=>{
 const trace=run('values = [1]\nvalues.append(2)\nprint(values)','python');
 assert.equal(trace.rows[1].vars[0][1],'[1]');
 assert.equal(trace.rows[2].vars[0][1],'[1, 2]');
 assert.match(run('a = [0] * 10000000','python').error,/limit/i);
 assert.match(run('a = []\na.append(a)','python').error,/nesting limit/);
});
test('C arrays, indexed scanf and caller-owned outputs work across frames',()=>{
 const src=[
   'void stats(int *arr,int n,int *low,int *sum){',
   '  *low=*arr; *sum=0;',
   '  for(int i=0;i<n;i++){',
   '    if(*(arr+i)<*low) *low=*(arr+i);',
   '    *sum=*sum+*(arr+i);',
   '  }',
   '}',
   'int main(){',
   '  int data[5],n,i,low,sum;',
   '  scanf("%d",&n);',
   '  for(i=0;i<n;i++)scanf("%d",&data[i]);',
   '  stats(data,n,&low,&sum);',
   '  printf("%d %d",low,sum);',
   '  return 0;',
   '}'
 ].join('\n');
 const g=graphs(src,'c');
 for(const [input,expected] of [['4 8 3 -7 5','-7 9'],['1 0','0 0'],['5 -1 -1 -1 -1 -1','-1 -5']]){
   const r=Trace.run(g,'c',input,1);
   assert.equal(r.error,undefined);assert.equal(r.output,expected);
   assert.equal(r.rows[0].stack.join(','),'main');
   assert.ok(r.rows.some(row=>row.stack.join(',')==='main,stats'));
   assert.equal(Object.fromEntries(r.rows.at(-1).vars).sum,Number(expected.split(' ')[1]));
   assert.equal(Object.fromEntries(r.rows[1].vars).data,'[]');
 }
 assert.match(Trace.run(g,'c','3, 5').error,/main.*Line 11.*input 3.*data\[1\]/);
 assert.match(Trace.run(g,'c','6 1 2 3 4 5 6').error,/data\[5\].*range/);
 assert.match(Trace.run(g,'c','0').error,/main.*stats.*Line 2.*data\[0\]/);
 assert.match(run('int main(){int a[2];a[-1]=1;}').error,/range/);
 assert.match(run('int main(){int x[99999999];}').error,/length/);
});
