import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWebsiteDraft,pageSlug,safeSourceUrl} from '../assets/editor/wix-import.mjs';
import {normalizeSiteV2} from '../lib/site-model-v2.mjs';
const current={site:{name:'Parsen',lang:'nb'}};
test('links resolve only web URLs without credentials',()=>{
  assert.equal(safeSourceUrl('../one.jpg','https://example.com/dir/foo'),'https://example.com/one.jpg');
  for(const u of ['javascript:alert(1)','data:text/html,abc','file:///tmp/test','https://name:secret@example.com/','blob:abc','/no-base'])assert.equal(safeSourceUrl(u),null,u);
});
test('filenames produce unique and non-reserved page ids',()=>{
  const used=new Set(['home']);
  assert.deepEqual(['Østfold','Østfold','login','Home','2026'].map(x=>pageSlug(x,used)),['ostfold','ostfold-2','page-login','page-home','page-2026']);
});
test('converted pages are native, editable v2 with unsquashed images and no duplicated assets',()=>{
  const s={title:'Hjem',blocks:[[{kind:'text',tag:'h1',content:'Velkommen'},{kind:'image',url:'https://example.com/one.jpg',alt:'One'}]]};
  const d=normalizeSiteV2(buildWebsiteDraft(current,[s,{...s,title:'Om oss'}]));
  assert.deepEqual(d.pages.map(p=>[p.id,p.path]),[['home','/'],['om-oss','/om-oss']]);
  assert.equal(d.assets.length,1);
  assert.equal(Object.values(d.nodes).filter(n=>n.type==='image'&&n.props.fit==='contain').length,2);
  assert.ok(d.header);
  assert.throws(()=>buildWebsiteDraft(current,[]),/Choose 1/);
});
