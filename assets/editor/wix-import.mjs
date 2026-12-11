// Inert HTML-to-Nimble conversion. No network fetch, scripts, embeds or automatic publishing.
const IGNORE = 'script,style,iframe,object,embed,svg,canvas,template,noscript,form,header,footer,nav,[hidden],[aria-hidden="true"]';
const COPY = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,figcaption,button,a,img,[data-image-info]';
const SPACE = /\s+/g;
const TEMPLATE = /^(?:lorem ipsum|share information on a previous project|this is the space to introduce|give a brief overview of the types of projects|describe the service and how your customers|case study title\b|add your text here|read more$)/i;
const RESERVED = new Set(['api','assets','uploads','published','builder','editor','login','control-panel','robots','sitemap']);
const flat = (s, max=1000) => String(s ?? '').replace(SPACE,' ').trim().slice(0,max);

export function safeSourceUrl(value, base) {
  if(typeof value!=='string'||!value.trim()||value.length>3000)return null;
  try {
    const u=base?new URL(value.trim(),base):new URL(value.trim());
    return /^https?:$/.test(u.protocol)&&!u.username&&!u.password?u.href:null;
  }catch{return null;}
}
export function pageSlug(title, used) {
  let stem=String(title).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/ø/g,'o').replace(/æ/g,'ae').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,50).replace(/-+$/,'');
  if(!/^[a-z]/.test(stem))stem='page'+(stem?'-'+stem:'');
  if(RESERVED.has(stem)||stem==='home')stem='page-'+stem;
  let id=stem,n=2;
  while(used.has(id))id=stem+'-'+n++;
  used.add(id);return id;
}
function linkFor(raw,base){
  if(!raw)return null;
  const value=raw.trim();
  if(/^mailto:[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/i.test(value))return{to:'email',address:value.slice(7)};
  if(/^tel:\+?[0-9 -]{4,30}$/i.test(value))return{to:'phone',number:value.slice(4)};
  const href=safeSourceUrl(value,base);
  return href?{to:'url',href}:null;
}
function mediaFrom(el,base) {
  if(el.hasAttribute('data-image-info')) {
    try{
      const data=JSON.parse(el.getAttribute('data-image-info')).imageData;
      if(data?.uri&&/^[\w~.-]+$/.test(data.uri)&&!data.uri.includes('..'))
        return{url:'https://static.wixstatic.com/media/'+data.uri,alt:flat(data.alt||data.name,190)};
    }catch{}
  }
  if(el.localName!=='img')return null;
  const url=safeSourceUrl(el.getAttribute('src')||el.getAttribute('data-src'),base);
  return url?{url,alt:flat(el.getAttribute('alt'),190)}:null;
}
export function extractSnapshot(html, {document,filename='',base='',skipEnglish=false}={}) {
  if(typeof html!=='string'||html.length>3_000_000)throw Error('Use a rendered HTML file no larger than 3 MB.');
  if(!document?.createElement)throw Error('A browser document is required.');
  const tpl=document.createElement('template'); tpl.innerHTML=html;
  const fragment=tpl.content, source=fragment.querySelector('[id^="PAGE_SECTIONS"],[data-testid="pages-container"]')||fragment.querySelector('main,[role="main"]')||fragment;
  const baseUrl=safeSourceUrl(fragment.querySelector('link[rel="canonical"]')?.getAttribute('href'))||safeSourceUrl(base);
  const title=flat(source.querySelector('h1')?.textContent||fragment.querySelector('title')?.textContent||filename.replace(/\.html?$/i,''),120)||'Imported page';
  const omitted={template:0,english:0,unavailableMedia:0};
  const blocks=[];
  const roots=source===fragment?[source]:[...source.children].some(e=>e.matches('section,[id^="comp-"]'))?[...source.children].filter(e=>e.matches('section,[id^="comp-"]')):[source];
  for(const root of roots){
    const entries=[], seenMedia=new Set();
    for(const el of root.querySelectorAll(COPY)){
      if(el.closest(IGNORE))continue;
      const lang=el.closest('[lang]')?.getAttribute('lang');
      // Only filter explicitly marked English; never guess the language of unmarked copy.
      if(skipEnglish&&lang&&/^en(?:-|$)/i.test(lang)){omitted.english++;continue;}
      if(el.localName==='img'||el.hasAttribute('data-image-info')){
        if(el.localName==='img'&&el.parentElement?.closest('[data-image-info]')&&mediaFrom(el.parentElement.closest('[data-image-info]'),baseUrl))continue;
        const media=mediaFrom(el,baseUrl);
        if(!media){omitted.unavailableMedia++;continue;}
        if(!seenMedia.has(media.url)){seenMedia.add(media.url);entries.push({kind:'image',...media});}
        continue;
      }
      if(el.localName==='a'&&el.parentElement?.closest('h1,h2,h3,h4,h5,h6,p,li,blockquote,figcaption,button'))continue;
      if(el.querySelector('h1,h2,h3,h4,h5,h6,p,li,blockquote,figcaption,button'))continue;
      const content=flat(el.textContent,1200);
      if(!content)continue;
      if(TEMPLATE.test(content)){omitted.template++;continue;}
      const tag=el.localName;
      const childLink=el.querySelector('a[href]');
      const link=linkFor(el.getAttribute('href')||((childLink&&flat(childLink.textContent)===content)?childLink.getAttribute('href'):null),baseUrl);
      entries.push({kind:'text',tag:/^h[1-6]$/.test(tag)?tag:'p',content:tag==='li'?'• '+content:content,link});
      if(entries.length>=160)throw Error('A section has too many elements. Split the source HTML and try again.');
    }
    if(entries.some(b=>b.kind==='image'||b.tag==='p'))blocks.push(entries);
  }
  if(!blocks.length)throw Error('No finished page content found. Select the rendered page or its saved preview frame, not the Wix editor shell.');
  if(blocks.length>40)throw Error('Use no more than 40 sections per source page.');
  return {title,blocks,omitted};
}

export function buildWebsiteDraft(current, snapshots) {
  if(!Array.isArray(snapshots)||!snapshots.length||snapshots.length>12)throw Error('Choose 1–12 rendered page files, home first.');
  const nodes={}, assets=[], urls=new Set(), used=new Set(['home']);
  let sequence=0;
  const node=(type,value={})=>{const id='import-'+(++sequence);nodes[id]={id,type,...value};return id;};
  const pages=snapshots.map((entry,i)=>{
    const id=i?pageSlug(entry.title,used):'home';
    const children=entry.blocks.map(block=>{
      const ids=block.map(b=>{
        if(b.kind==='image'){
          if(!urls.has(b.url)){urls.add(b.url);assets.push({id:'import-media-'+assets.length,name:b.alt||'Source image',kind:'image',url:b.url});}
          return node('image',{name:b.alt||'Photo',props:{src:b.url,alt:b.alt,fit:'contain'},place:{desktop:{width:'100%',maxWidth:'920px',height:'auto',alignSelf:'center'}}});
        }
        return node('text',{name:b.content.slice(0,100),props:{doc:[{t:b.tag,c:[{text:b.content,...(b.link?{link:b.link}:{})}]}]}});
      });
      return node('section',{name:(block.find(b=>b.kind==='text')?.content||'Imported section').slice(0,100),children:ids,layout:{desktop:{mode:'stack',direction:'column',align:'stretch',contentWidth:'1080px',rowGap:'20px',padding:['44px','28px','44px','28px']}}});
    });
    return {id,name:entry.title,path:i?'/'+id:'/',children,showHeader:true,showFooter:false};
  });
  if(Object.keys(nodes).length>1200||assets.length>350)throw Error('This import is too large. Choose fewer pages or images.');
  const menu=node('menu',{name:'Page navigation',props:{source:'site'},style:{desktop:{menuMode:'inline'},mobile:{menuMode:'hamburger'}}});
  const header=node('section',{name:'Header',tag:'header',children:[menu],layout:{desktop:{mode:'stack',contentWidth:'1080px',padding:['16px','24px','16px','24px']}}});
  return {version:2,site:{...current.site,socialImage:''},design:current.design,breakpoints:current.breakpoints,assets,pages,nodes,header};
}
