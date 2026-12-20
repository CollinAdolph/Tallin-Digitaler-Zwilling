// Nachgebauter digitaler Zwilling: Innenstadt Tallinn (960 × 1000 m) aus offenen Daten der Stadt.
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const C={a:'#1d6a49',b:'#4b3f8f',p:'#a8600f',heat:'#c8412f',air:'#2f7fa8'};
const fmt=(n,d=1)=>n.toLocaleString('de-DE',{minimumFractionDigits:d,maximumFractionDigits:d});

// ---------- Sonnenstand (vereinfachte Formel nach NOAA/Astronomical Almanac) ----------
function sun(date,latDeg=59.437,lon=24.745){
  const r=Math.PI/180,lat=latDeg*r,d=(date-Date.UTC(2000,0,1,12))/864e5;
  const g=(357.529+0.98560028*d)*r,q=280.459+0.98564736*d;
  const L=(q+1.915*Math.sin(g)+0.02*Math.sin(2*g))*r,e=(23.439-3.6e-7*d)*r;
  const ra=Math.atan2(Math.cos(e)*Math.sin(L),Math.cos(L)),dec=Math.asin(Math.sin(e)*Math.sin(L));
  const gmst=((18.697374558+24.06570982441908*d)%24+24)%24,H=(gmst*15+lon)*r-ra;
  const el=Math.asin(Math.sin(lat)*Math.sin(dec)+Math.cos(lat)*Math.cos(dec)*Math.cos(H));
  const az=Math.atan2(-Math.sin(H),Math.tan(dec)*Math.cos(lat)-Math.sin(lat)*Math.cos(H));
  return {el,az};
}
{const s=sun(new Date(Date.UTC(2026,5,21,10,20)));console.assert(Math.abs(s.el*180/Math.PI-54)<1.5,'Sonnenhöhe Mittsommer');}
const DAYS=[['21. März',2,20,2],['21. Juni',5,21,3],['21. Dezember',11,21,2]]; // Monat (0-basiert), Tag, UTC-Versatz Tallinn

const ui=(tag,cls,txt,parent)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;if(parent)parent.append(e);return e};

let checked=0,D,R,scene,cam,ctl,renderer,light,ground,groundMat,orthoTex,bld,bldStarts,crowns,trunks,pCrowns,pTrunks,labels=[],layerObj={},planted=[],cur=null,need=true;
const hosts=[...document.querySelectorAll('.t3')];
if(hosts.length)init().catch(e=>{console.error(e);hosts.forEach(h=>{h.classList.add('fail');ui('p','small','3D-Modell konnte nicht geladen werden. Live: 3d.tallinn.ee',h)})});

async function init(){
  D=await (await fetch('twin.json')).json();
  // Safari verliert den WebGL-Kontext unter Last immer wieder: dort leichtere Einstellungen
  const saf=/^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);
  renderer=new THREE.WebGLRenderer({antialias:!saf,powerPreference:'default'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,saf?1:1.5));renderer.shadowMap.enabled=true;renderer.shadowMap.type=saf?THREE.PCFShadowMap:THREE.PCFSoftShadowMap;
  renderer.domElement.className='t3c';
  let lostT;const blank=on=>hosts.forEach(h=>h.classList.toggle('blank',on));
  // kurzer Verlust wird still überbrückt, der Hinweis kommt erst, wenn der Kontext nicht zurückkehrt
  renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();clearTimeout(lostT);lostT=setTimeout(()=>blank(true),4000)});
  renderer.domElement.addEventListener('webglcontextrestored',()=>{clearTimeout(lostT);blank(false);need=true});
  scene=new THREE.Scene();scene.background=new THREE.Color('#dfe9ee');scene.fog=new THREE.Fog('#dfe9ee',1100,3200);
  cam=new THREE.PerspectiveCamera(40,1,2,6000);
  ctl=new OrbitControls(cam,renderer.domElement);ctl.maxPolarAngle=Math.PI*0.47;ctl.minDistance=40;ctl.maxDistance=1800;ctl.enableDamping=false;
  ctl.addEventListener('change',()=>need=true);
  scene.add(new THREE.HemisphereLight('#ffffff','#9da396',0.6));
  light=new THREE.DirectionalLight('#fff6e6',3.4);light.castShadow=true;
  const sz=(innerWidth<900||saf)?1024:2048;light.shadow.mapSize.set(sz,sz);
  Object.assign(light.shadow.camera,{left:-560,right:560,top:560,bottom:-560,near:10,far:3000});light.shadow.bias=-0.0006;light.shadow.normalBias=0.6;
  scene.add(light,light.target);

  // Boden mit Orthofoto
  orthoTex=await new THREE.TextureLoader().loadAsync('img/ortho.jpg');orthoTex.colorSpace=THREE.SRGBColorSpace;orthoTex.anisotropy=8;
  groundMat=new THREE.MeshLambertMaterial({map:orthoTex});
  ground=new THREE.Mesh(new THREE.PlaneGeometry(960,1000).rotateX(-Math.PI/2),groundMat);ground.receiveShadow=true;ground.name='ground';scene.add(ground);

  // Gebäude (707 Grundrisse, Höhe aus dem Gebäuderegister)
  const shapeOf=r=>{const s=new THREE.Shape(r[0].map(([x,y])=>new THREE.Vector2(x,y)));r.slice(1).forEach(h=>s.holes.push(new THREE.Path(h.map(([x,y])=>new THREE.Vector2(x,y)))));return s};
  const gs=[];bldStarts=[];let tri=0;
  D.b.forEach(b=>{let g=new THREE.ExtrudeGeometry(shapeOf(b.r),{depth:b.h,bevelEnabled:false}).rotateX(-Math.PI/2);if(g.index)g=g.toNonIndexed();bldStarts.push(tri);tri+=g.attributes.position.count/3;gs.push(g)});
  const bg=mergeGeometries(gs);
  // Farbe je Gebäude nach Höhe (für „Höhen einfärben“), sonst neutral
  const col=new Float32Array(bg.attributes.position.count*3),ramp=h=>new THREE.Color().setHSL(0.11-Math.min(h,40)/40*0.11,0.55,0.86-Math.min(h,40)/40*0.42);
  D.b.forEach((b,i)=>{const c=ramp(b.h),a=bldStarts[i]*3,e=(i+1<bldStarts.length?bldStarts[i+1]:tri)*3;for(let k=a;k<e;k++){col[k*3]=c.r;col[k*3+1]=c.g;col[k*3+2]=c.b}});
  bg.setAttribute('color',new THREE.BufferAttribute(col,3));
  bld=new THREE.Mesh(bg,new THREE.MeshLambertMaterial({color:'#faf8f3'}));bld.castShadow=bld.receiveShadow=true;scene.add(bld);
  const edges=new THREE.LineSegments(new THREE.EdgesGeometry(bg,35),new THREE.LineBasicMaterial({color:'#8a918b',transparent:true,opacity:.55}));scene.add(edges);layerObj.bld=[bld,edges];

  // Straßenbäume aus dem Laserscan 2024: Höhe und Kronenfläche je Baum
  const crownGeo=new THREE.SphereGeometry(1,14,10),trunkGeo=new THREE.CylinderGeometry(.22,.3,1,6).translate(0,.5,0);
  const mk=(n,col)=>{const c=new THREE.InstancedMesh(crownGeo,new THREE.MeshLambertMaterial({color:col}),n),t=new THREE.InstancedMesh(trunkGeo,new THREE.MeshLambertMaterial({color:'#6b5440'}),n);c.castShadow=t.castShadow=true;c.receiveShadow=true;scene.add(c,t);return [c,t]};
  [crowns,trunks]=mk(D.t.length,'#3d8a5a');
  D.t.forEach((t,i)=>{setTree(crowns,trunks,i,t[0],t[1],t[2],t[3]);crowns.setColorAt(i,new THREE.Color().setHSL(0.30+((i*37)%11-5)*0.006,0.42,0.30+((i*53)%9)*0.012))});crowns.instanceColor.needsUpdate=true;crowns.material.color.set('#ffffff');
  [pCrowns,pTrunks]=mk(600,'#9bd3a8');pCrowns.count=pTrunks.count=0;
  layerObj.trees=[crowns,trunks,pCrowns,pTrunks];

  // Flächen: Grünflächen (Flächennutzungsplan), Grünkorridor, Hitzeinseln 19.06.2021
  const flat=(list,col,op,y)=>{const g=mergeGeometries(list.map(r=>new THREE.ShapeGeometry(shapeOf(r)).rotateX(-Math.PI/2)));const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:op,depthWrite:false}));m.position.y=y;m.renderOrder=2;m.visible=false;scene.add(m);return m};
  layerObj.green=[flat(D.g.map(g=>g.r),C.a,.5,.4)];
  layerObj.corr=[flat(D.cp.map(c=>c.r),C.air,.38,.6)];
  layerObj.heat=[flat(D.h,C.heat,.42,.8)];
  // geplante Begrünung (Stadt Tallinn, 2025)
  const pins=new THREE.Group();D.p.forEach(([x,y])=>{const m=new THREE.Mesh(new THREE.CylinderGeometry(4,4,30,12).translate(0,15,0),new THREE.MeshLambertMaterial({color:C.p}));m.position.set(x,0,-y);pins.add(m)});pins.visible=false;scene.add(pins);layerObj.plan=[pins];
  layerObj.ortho=[];

  // Ortsnamen
  D.lab.forEach(([n,x,y])=>labels.push({n,v:new THREE.Vector3(x,25,-y)}));
  const PDE={'Taani kuninga aia':'Beet im Garten des Dänischen Königs','Kaarli puiestee':'Dauerbepflanzung, Mittelinsel Kaarli puiestee'};
  D.p.forEach(([x,y,n,yr])=>{const k=Object.keys(PDE).find(k=>n.startsWith(k));labels.push({n:'Geplant '+yr+': '+(k?PDE[k]:n.trim()),v:new THREE.Vector3(x,34,-y),plan:true})});

  hosts.forEach(buildUI);
  new ResizeObserver(()=>{if(cur)fit()}).observe(document.body);
  const pick=watchPick();
  // Aktivierung: Präsentation per Folienwechsel, Handout per Sichtbarkeit
  if(document.body.classList.contains('handout')){
    // Es gibt nur eine Zeichenfläche: Sie wandert immer in die am meisten sichtbare Ansicht (vorher blieb beim Zurückscrollen eine leere Ansicht stehen)
    const vis=new Map(),io=new IntersectionObserver(es=>{es.forEach(e=>vis.set(e.target,e.intersectionRatio));let best=null,r=.15;vis.forEach((v,h)=>{if(v>r){r=v;best=h}});if(best&&best!==cur&&!document.querySelector(".t3.big"))activate(best)},{threshold:[0,.15,.3,.45,.6,.75,.9,1]});
    hosts.forEach(h=>{io.observe(h);h.addEventListener('pointerdown',()=>{if(cur!==h)activate(h)},true)});
  } else {
    const check=()=>{const h=document.querySelector('.s.on .t3');if(h&&h!==cur)activate(h)};
    document.addEventListener('slidechange',check);check();
  }
  loop();
}

function plantAt(x,y,h=8,a=28.3){if(planted.length>=600)return false;planted.push([x,y]);const i=planted.length-1;pCrowns.count=pTrunks.count=planted.length;setTree(pCrowns,pTrunks,i,x,y,h,a);return true}
function avenue(){let n=0;const near=(x,y)=>D.t.some(t=>Math.hypot(t[0]-x,t[1]-y)<7)||planted.some(p=>Math.hypot(p[0]-x,p[1]-y)<7);
  D.bl.forEach(l=>{for(let i=0;i<l.length-1;i++){const [x0,y0]=l[i],[x1,y1]=l[i+1],L=Math.hypot(x1-x0,y1-y0);for(let d=0;d<L;d+=12){const x=x0+(x1-x0)*d/L,y=y0+(y1-y0)*d/L;if(Math.abs(x)<475&&Math.abs(y)<495&&!near(x,y)&&plantAt(x,y))n++}}});return n}
function setTree(c,t,i,x,y,h,area){
  const r=Math.max(1.2,Math.sqrt(area/Math.PI)),ch=Math.min(h*.7,Math.max(2*r,3)),m=new THREE.Matrix4();
  m.compose(new THREE.Vector3(x,h-ch/2,-y),new THREE.Quaternion(),new THREE.Vector3(r,ch/2,r));c.setMatrixAt(i,m);
  m.compose(new THREE.Vector3(x,0,-y),new THREE.Quaternion(),new THREE.Vector3(1,Math.max(1,h-ch*.8),1));t.setMatrixAt(i,m);
  c.instanceMatrix.needsUpdate=t.instanceMatrix.needsUpdate=true;
}

// ---------- Modi und Bedienelemente ----------
const LAYERS=[['ortho','Luftbild'],['bld','Gebäude'],['trees','Straßenbäume'],['green','Grünflächen'],['corr','Grünkorridor'],['heat','Hitzeinseln 2021'],['plan','geplantes Grün']];
const MODES={
 overview:{layers:{ortho:1,bld:1,trees:1},cam:[420,520,-560,0,0,0],tools:['layers'],hint:'Ziehen dreht, zwei Finger zoomen. Gebäude oder Baum antippen zeigt den Datensatz.'},
 trees:{layers:{ortho:1,bld:1,trees:1},cam:[170,150,-360,10,0,-170],tools:['stats'],hint:'Tippe einen Baum an: So sieht ein Baum als Datensatz aus.'},
 sun:{layers:{ortho:1,bld:1,trees:1},cam:[260,300,-380,40,0,-110],tools:['sun','plant'],hint:'Wähle Tag und Uhrzeit. Mit „Bäume pflanzen“ setzt du neue Bäume und siehst ihren Schatten.',sun:[1,14]},
 uses:{layers:{ortho:1,bld:1,trees:1},cam:[420,520,-560,0,0,0],tools:['uses'],hint:''}
};
const USE_DE={'Muu kolme või enama korteriga elamu':'Mehrfamilienhaus','Büroohoone':'Bürogebäude','Elamu, kooli vms abihoone':'Nebengebäude','Üksikelamu':'Einfamilienhaus','Restoran':'Restaurant','Hotell, motell, külalistemaja':'Hotel, Gästehaus','Kohvik, baar või söökla':'Café, Bar, Kantine','Muu erihoone':'Sondergebäude','Muu terminalihoone':'Terminalgebäude','Kirik, katedraal, mošee, sünagoog, palvemaja või kabel':'Kirche oder Gotteshaus','Muuseum, kunstigalerii':'Museum, Galerie','Teater, kino, kontserdi- ja universaalsaalide hoone':'Theater, Kino, Konzerthaus','Põhikooli või gümnaasiumi õppehoone':'Schule','Muu kaubandushoone':'Handelsgebäude','Kaubandushoone':'Handelsgebäude','Muu toitlustushoone':'Gastronomie','Energeetikatööstuse hoone':'Energieanlage','Kahe korteriga elamu':'Zweifamilienhaus','Muu haridus- või teadushoone':'Bildung, Forschung','Muu tööstushoone':'Industriegebäude','Muu laohoone':'Lager','Garaaž':'Garage','Ajalooline või kaitse all olev  hoone':'denkmalgeschütztes Gebäude'};
const USES=[
 ['Planen','Stadtplanung','Wo liegen Grünflächen, wo der Grünkorridor, wo plant die Stadt neues Grün?',{ortho:1,bld:1,green:1,corr:1,plan:1},[380,620,-420,0,0,0],null,false],
 ['Simulieren','Planung, Klimaanpassung','Wie fällt der Schatten am kürzesten Tag des Jahres um 12 Uhr?',{bld:1,trees:1},[260,300,-380,40,0,-110],[2,12],false],
 ['Beteiligen','Bürgerinnen und Bürger','Wo würde ich einen Baum pflanzen? Tippe auf den Boden.',{ortho:1,bld:1,trees:1},[260,300,-380,40,0,-110],[1,14],true],
 ['Pflegen und verwalten','Grünflächenamt','Wie hoch ist jeder Straßenbaum, wie groß seine Krone? Tippe einen Baum an.',{ortho:1,bld:1,trees:1},[170,150,-360,10,0,-170],null,false]];

function buildUI(h){
  const m=MODES[h.dataset.mode]||MODES.overview;h.st={layers:{...m.layers},cam:m.cam,sun:m.sun||[1,13],plant:false,mode:h.dataset.mode};
  const top=ui('div','t3bar',null,h),info=ui('div','t3info',null,h),lab=ui('div','t3lab',null,h);h.info=info;h.lab=lab;
  ui('span','t3hint',m.hint,info);h.card=ui('div','t3card',null,info);
  const btn=(txt,on,fn,par=top)=>{const b=ui('button','t3b',txt,par);b.setAttribute('aria-pressed',!!on);b.onclick=()=>fn(b);return b};
  if(m.tools.includes('layers'))btn('Höhen einfärben',false,b=>{h.st.hc=!h.st.hc;b.setAttribute('aria-pressed',h.st.hc);apply(h)});
  if(m.tools.includes('layers'))LAYERS.forEach(([k,n])=>btn(n,h.st.layers[k],b=>{h.st.layers[k]=!h.st.layers[k];b.setAttribute('aria-pressed',h.st.layers[k]);apply(h)}));
  if(m.tools.includes('stats')){const hs=D.t.map(t=>t[2]),avg=hs.reduce((a,b)=>a+b,0)/hs.length;ui('span','t3stat',D.t.length+' Straßenbäume im Ausschnitt · Ø Höhe '+fmt(avg)+' m · höchster '+fmt(Math.max(...hs))+' m',top)}
  if(m.tools.includes('sun')||m.tools.includes('uses')){
    const sb=ui('div','t3sun',null,top);h.sunBtns=DAYS.map((d,i)=>btn(d[0],i==h.st.sun[0],()=>{h.st.sun[0]=i;apply(h)},sb));
    const lb=ui('label','t3time',null,sb),rg=ui('input',null,null,lb);rg.type='range';rg.min=5;rg.max=21;rg.step=.5;rg.value=h.st.sun[1];rg.setAttribute('aria-label','Uhrzeit');h.tlab=ui('span',null,'',lb);
    rg.oninput=()=>{h.st.sun[1]=+rg.value;apply(h)};h.range=rg;
    const play=btn('Tagesverlauf abspielen',false,b=>{if(h.timer){clearInterval(h.timer);h.timer=null;b.textContent='Tagesverlauf abspielen';b.setAttribute('aria-pressed',false);return}
      b.textContent='Stopp';b.setAttribute('aria-pressed',true);let t=5;h.timer=setInterval(()=>{t+=.25;if(t>21||cur!==h){clearInterval(h.timer);h.timer=null;b.textContent='Tagesverlauf abspielen';b.setAttribute('aria-pressed',false);return}h.st.sun[1]=t;rg.value=t;apply(h)},90)},sb);if(m.tools.includes('uses'))sb.style.display='none';h.sunBar=sb;
  }
  if(m.tools.includes('plant')||m.tools.includes('uses')){
    h.plantBtn=btn('Bäume pflanzen',false,b=>{h.st.plant=!h.st.plant;b.setAttribute('aria-pressed',h.st.plant);need=true});
    h.ave=btn('Allee-Szenario',false,b=>{const n=avenue();h.card.textContent='';ui('h4',null,'Allee-Szenario: '+n+' neue Bäume',h.card);ui('p',null,'Alle 12 m ein Baum entlang der Straßen, für die die Stadt Straßengrün vorsieht oder als nötig einstuft („Tänavahaljastus või tänavahaljastuse vajadus“) – nur dort, wo noch kein Baum steht. Neue Kronenfläche: '+n+' × 28,3 m² = '+fmt(n*28.3,0)+' m² (Krone 6 m: π · 3² m²).',h.card);ui('p','src','Modell: 8 m hoch, Krone 6 m. Straßenlinien: Stadt Tallinn [16]',h.card);apply(h)});
    h.undo=btn('Zurücksetzen',false,()=>{planted.length=0;pCrowns.count=pTrunks.count=0;h.card.textContent='';showPlanted(h);need=true});
    if(m.tools.includes('uses'))h.plantBtn.style.display=h.undo.style.display=h.ave.style.display='none';
  }
  if(m.tools.includes('uses')){
    const ub=ui('div','t3uses',null,top);top.prepend(ub);
    h.useBtns=USES.map((u,i)=>btn(u[0],i==0,b=>useSel(h,i),ub));useSel(h,0,true);
  }
  btn('Ansicht zurücksetzen',false,()=>{setCam(h.st.cam);need=true});
  // eigenes Vollbild per CSS: die Fullscreen-API fehlt auf dem iPhone und ist im claude.ai-Rahmen gesperrt
  const fs=btn('⤢',false,()=>big(h,!h.classList.contains('big')));fs.setAttribute('aria-label','Vollbild');fs.title='Vollbild';h.fs=fs;
  const leg=ui('div','t3leg',null,info);h.leg=leg;
}
function useSel(h,i,quiet){
  const u=USES[i];h.useBtns.forEach((b,j)=>b.setAttribute('aria-pressed',i==j));
  h.st.layers={...u[3]};h.st.cam=u[4];h.st.plant=u[6];if(u[5])h.st.sun=[...u[5]];
  h.sunBar.style.display=u[5]?'':'none';h.plantBtn.style.display=h.undo.style.display=h.ave.style.display=u[6]?'':'none';h.plantBtn.setAttribute('aria-pressed',u[6]);
  h.card.textContent='';const p=ui('p',null,null,h.card);const b=ui('b',null,'Wer: ',p);p.append(u[1]);const q=ui('p',null,null,h.card);ui('b',null,'Frage: ',q);q.append(u[2]);
  if(!quiet&&cur===h){apply(h);setCam(u[4])}
}
function setCam(c){cam.position.set(c[0],c[1],-c[2]);ctl.target.set(c[3],c[4],-c[5]);ctl.update();need=true}

function activate(h){
  if(cur&&cur!==h)cur.lab.textContent='';
  cur=h;h.prepend(renderer.domElement);fit();apply(h);setCam(h.st.cam);
}
function big(h,on){h.classList.toggle('big',on);document.documentElement.classList.toggle('t3big',on);h.fs.textContent=on?'✕':'⤢';h.fs.setAttribute('aria-label',on?'Vollbild schließen':'Vollbild');h.fs.title=on?'Vollbild schließen (Esc)':'Vollbild';
  if(on&&cur!==h)activate(h);requestAnimationFrame(()=>{if(cur)fit()})}
addEventListener('keydown',e=>{const b=document.querySelector('.t3.big');if(e.key==='Escape'&&b)big(b,false)});
addEventListener('resize',()=>{if(cur)fit()});
function fit(){const w=cur.clientWidth,hh=cur.clientHeight;renderer.setSize(w,hh,false);renderer.domElement.style.width='100%';renderer.domElement.style.height='100%';cam.aspect=w/hh;cam.updateProjectionMatrix();need=true}

function apply(h){
  const L=h.st.layers;for(const [k] of LAYERS){(layerObj[k]||[]).forEach(o=>o.visible=!!L[k])}
  bld.material.vertexColors=!!h.st.hc;bld.material.color.set(h.st.hc?'#ffffff':'#faf8f3');bld.material.needsUpdate=true;
  groundMat.map=L.ortho?orthoTex:null;groundMat.color.set(L.ortho?'#ffffff':'#d4dacf');groundMat.needsUpdate=true;
  // Sonne
  const [di,hr]=h.st.sun,d=DAYS[di],utc=Date.UTC(2026,d[1],d[2],0,0)+(hr-d[3])*36e5,s=sun(new Date(utc));
  const el=Math.max(s.el,0.02),dir=new THREE.Vector3(Math.sin(s.az)*Math.cos(el),Math.sin(el),-Math.cos(s.az)*Math.cos(el));
  light.position.copy(dir.multiplyScalar(1500));light.intensity=s.el>0?3.4:0.15;light.target.position.set(0,0,0);
  if(h.sunBtns){h.sunBtns.forEach((b,i)=>b.setAttribute('aria-pressed',i==di));const hh=Math.floor(hr),mm=hr%1?'30':'00';h.tlab.textContent=hh+':'+mm+' Uhr · Sonnenhöhe '+fmt(Math.max(0,s.el*180/Math.PI),0)+'°'+(s.el<=0?' (Sonne unter dem Horizont)':'');if(h.range)h.range.value=hr}
  // Legende
  h.leg.textContent='';const items=[['bld','#d9d5cc','Gebäude: Grundriss und Höhe aus dem Gebäuderegister'],['trees','#3d8a5a','Straßenbäume: Höhe und Kronenfläche aus dem Laserscan 2024'],['green',C.a,'Grünflächen laut Flächennutzungsplan Kesklinn'],['corr',C.air,'Grünkorridor (Bastionsgürtel, 100 m)'],['heat',C.heat,'Hitzeinseln am 19.06.2021'],['plan',C.p,'geplante Begrünung (Stadt, 2025)']];
  items.filter(i=>L[i[0]]).forEach(([k,c,t])=>{const s=ui('span',null,null,h.leg);const i=ui('i',null,null,s);i.style.background=c;s.append(t)});
  if(h.st.hc){const s=ui('span',null,null,h.leg);const i=ui('i',null,null,s);i.style.background='linear-gradient(90deg,'+['#f5e6c8','#c98a3c','#7a4a17'].join(',')+')';i.style.width='42px';s.append('Gebäudehöhe: niedrig → 40 m und mehr')}
  if(planted.length&&L.trees){const s=ui('span',null,null,h.leg);const i=ui('i',null,null,s);i.style.background='#8bc99c';s.append(planted.length+' neu gepflanzt (Modell: 8 m hoch, Krone 6 m)')}
  need=true;
}
function showPlanted(h){apply(h)}

// ---------- Antippen: Datensatz zeigen oder Baum pflanzen ----------
function watchPick(){
  const ray=new THREE.Raycaster(),v=new THREE.Vector2();let down=null;
  renderer.domElement.addEventListener('pointerdown',e=>down=[e.clientX,e.clientY]);
  renderer.domElement.addEventListener('pointerup',e=>{
    if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>6||!cur)return;
    const r=renderer.domElement.getBoundingClientRect();v.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);ray.setFromCamera(v,cam);
    const h=cur;
    if(h.st.plant){const g=ray.intersectObject(ground)[0];if(g&&plantAt(g.point.x,-g.point.z))apply(h);return}
    const hits=ray.intersectObjects([crowns,pCrowns,bld].filter(o=>o.visible));
    const c=h.card;c.textContent='';
    if(!hits.length)return need=true;
    const hit=hits[0];
    if(hit.object===crowns){const t=D.t[hit.instanceId],d=2*Math.sqrt(t[3]/Math.PI);
      ui('h4',null,'Baum Nr. '+t[4]+' · Datensatz',c);
      [['Höhe',fmt(t[2])+' m'],['Kronenfläche',fmt(t[3],0)+' m²'],['Kronendurchmesser',fmt(d)+' m (2 × √('+fmt(t[3],0)+' m² ÷ π))']].forEach(([a,b])=>{const p=ui('p',null,null,c);ui('b',null,a+': ',p);p.append(b)});
      ui('p','src','Quelle: Stadt Tallinn, Bäume aus dem Laserscan 2024 (ALS)',c);
    } else if(hit.object===pCrowns){ui('h4',null,'Neu gepflanzter Baum (Modell)',c);ui('p',null,'Angenommen: 8 m hoch, Krone 6 m breit. Im echten Green Twin würde sein Wachstum über Jahre vorausberechnet.',c)}
    else {let lo=0,hi=bldStarts.length-1;const f=hit.faceIndex;while(lo<hi){const m=(lo+hi+1)>>1;if(bldStarts[m]<=f)lo=m;else hi=m-1}
      const b=D.b[lo];ui('h4',null,b.a||'Gebäude ohne Adresse',c);
      [['Nutzung',(USE_DE[b.u]||b.u||'–')+(USE_DE[b.u]?' („'+b.u+'“)':'')],['Höhe',fmt(b.h)+' m'],['Geschosse',b.f??'–']].forEach(([a,x])=>{const p=ui('p',null,null,c);ui('b',null,a+': ',p);p.append(String(x))});
      ui('p','src','Quelle: Gebäuderegister EHR / ETAK über Stadt Tallinn',c)}
    need=true;
  });
}

// ---------- Zeichnen nur bei Bedarf ----------
const pv=new THREE.Vector3();
function loop(){
  requestAnimationFrame(loop);
  if(cur&&cur.clientWidth&&Math.abs(cur.clientWidth-renderer.domElement.clientWidth)>1)fit();// Größe nachziehen, falls beim Aktivieren noch nicht gelayoutet
  if(!need||!cur)return;need=false;
  renderer.render(scene,cam);
  if(!checked){checked=1;const g=renderer.getContext(),px=new Uint8Array(4);g.readPixels(g.drawingBufferWidth>>1,g.drawingBufferHeight>>1,1,1,g.RGBA,g.UNSIGNED_BYTE,px);if(g.isContextLost()||px[3]===0)hosts.forEach(h=>h.classList.add('blank'))}
  const L=cur.st.layers,lab=cur.lab,w=cur.clientWidth,h=cur.clientHeight;lab.textContent='';
  labels.forEach(l=>{if(l.plan&&!L.plan)return;pv.copy(l.v).project(cam);if(pv.z>1||Math.abs(pv.x)>1||Math.abs(pv.y)>1)return;
    const s=ui('span',l.plan?'plan':'',l.n,lab);s.style.left=((pv.x+1)/2*w)+'px';s.style.top=((1-pv.y)/2*h)+'px'});
}
