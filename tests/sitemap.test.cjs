const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
let checker;try{checker=require('../scripts/check-sitemap.cjs');}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e;}
const base='https://parthvevahare.github.io/Flowchart-Generator-/';
const xml=urls=>'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(u=>'<url><loc>'+u+'</loc></url>').join('')+'</urlset>';
test('sitemap rejects doubled path slashes, duplicates, off-site and missing URLs',()=>{
 assert.ok(checker,'sitemap checker exists');
 const expected=[base,base+'guides/'];assert.deepEqual(checker.validateSitemap(xml(expected),expected),expected);
 for(const bad of [[base,base+'/sitemap.xml'],[base,base],[base,'https://example.com/'],[base]])assert.throws(()=>checker.validateSitemap(xml(bad),expected));
 assert.throws(()=>checker.validateSitemap('<html>not XML</html>',expected));
});
test('sitemap contains exactly the existing canonical public pages',()=>{
 assert.ok(checker);
 const root=path.join(__dirname,'..'),sitemap=fs.readFileSync(path.join(root,'sitemap.xml'),'utf8');
 const expected=['','privacy.html','terms.html','guides/',...['python-to-flowchart','c-to-flowchart','cpp-to-flowchart','java-to-flowchart','loop-and-decision-flowcharts','code-to-algorithm-and-pseudocode','export-flowcharts'].map(x=>'guides/'+x+'.html'),...require('../scripts/walkthroughs.cjs').examples.map(e=>e.file)].map(x=>base+x);
 const urls=checker.validateSitemap(sitemap,expected);
 for(const url of urls){const relative=url.slice(base.length),filename=path.join(root,relative.endsWith('/')?relative+'index.html':relative||'index.html');const html=fs.readFileSync(filename,'utf8');assert.ok(html.includes('rel="canonical" href="'+url+'"'),url+' agrees with canonical');}
});

test('the LLM index covers the canonical sitemap and both reading editions agree',()=>{
 const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
 const {examples}=require('../scripts/walkthroughs.cjs');
 const pages=read('LLMs.text').split('\f\n');
 const index=read('llms.txt'), full=read('llms-full.txt');
 const links=[...index.matchAll(/^- \[.+?\]\(([^)]+)\): /gm)].map(m=>m[1]);
 assert.deepEqual(links.sort(),[...checker.validateSitemap(read('sitemap.xml')),base+'llms-full.txt'].sort());
 assert.ok(examples.length>=100);
 assert.equal(pages.length,examples.length);
 for(const key of ['slug','source','answer','question']){
   assert.equal(new Set(examples.map(e=>e[key])).size,examples.length,key+' is unique');
 }
 for(const g of require('../scripts/guide-content.cjs')){
   assert.ok(full.includes(g.example));
   assert.ok(full.includes(base+'guides/'+g.slug+'.html'));
 }
 const directory=read('guides/index.html');
 examples.forEach((e,i)=>{
   assert.ok(directory.includes('href="'+e.slug+'.html"'));
   assert.ok(index.includes('['+e.question+']('+base+e.file+'): '+e.answer));
   assert.ok(full.includes(pages[i]));
   for(const value of ['Page '+(i+1)+' of '+pages.length,base+e.file,e.answer,e.source,e.alternate,'→ '+e.output,'→ '+e.other]){
     assert.ok(pages[i].includes(value),e.slug+' missing '+value);
   }
 });
});

test('decision counts reflect breaks, empty loops and both sides of a branch',()=>{
 const {examples,traces}=require('../scripts/walkthroughs.cjs');
 const data=traces();
 const trace=slug=>data[examples.findIndex(e=>e.slug===slug)];
 assert.deepEqual(trace('even-or-odd').rows,[[2,{yes:0,no:1},{yes:1,no:0}]]);
 assert.deepEqual(trace('factorial').rows,[[3,{yes:4,no:1},{yes:0,no:1}]]);
 assert.deepEqual(trace('sentinel-sum').rows[0],[3,{trips:3},{trips:1}]);
 assert.deepEqual(trace('factorial').history.at(-2),[4,'product = 120']);
});
