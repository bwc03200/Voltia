/* Voltia · Bornes publiques : carte, disponibilité en temps réel, fiches, filtres, favoris, avis,
   planificateur de trajet et carnet des recharges publiques.
   Données : base nationale IRVE (data.gouv.fr, licence ouverte), fonds de carte et itinéraires IGN Géoplateforme. */
(function(){
'use strict';
const VB=()=>window.VB;
const KEY='voltia-bornes';
const API='https://tabular-api.data.gouv.fr/api/resources/';
const STA='4ca78c71-4ea4-475d-bd3a-d4aef88f7bf8',DYN='89185b1f-f958-4c5b-9282-399a66ecee97';
const GEO='https://data.geopf.fr/geocodage/search';
const ROUTE='https://data.geopf.fr/navigation/itineraire';
const TILES='https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/png';
const COLS='id_station_itinerance,id_pdc_itinerance,nom_station,nom_enseigne,nom_operateur,adresse_station,implantation_station,puissance_nominale,prise_type_ef,prise_type_2,prise_type_combo_ccs,prise_type_chademo,prise_type_autre,gratuit,paiement_acte,paiement_cb,paiement_autre,tarification,condition_acces,reservation,horaires,accessibilite_pmr,restriction_gabarit,station_deux_roues,telephone_operateur,contact_operateur,cable_t2_attache,date_maj,consolidated_latitude,consolidated_longitude';
const PLUGS={t2:['Type 2','prise_type_2'],ccs:['Combo CCS','prise_type_combo_ccs'],cha:['CHAdeMO','prise_type_chademo'],ef:['Prise domestique','prise_type_ef'],all:['Toutes les prises','']};
const POW=[[0,'Toutes puissances'],[7,'7 kW et plus'],[22,'22 kW et plus'],[50,'50 kW et plus']];
const ST={libre:['Libre','var(--b-libre)','#15803d'],occupe:['Occupée','var(--b-occupe)','#c2410c'],hs:['Hors service','var(--b-hs)','#b91c1c'],inconnu:['Dispo inconnue','var(--b-inconnu)','#475569']};
const esc=x=>String(x==null?'':x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf=(n,d=0)=>(+n||0).toLocaleString('fr-FR',{minimumFractionDigits:d,maximumFractionDigits:d});
const km=(a,b,c,d)=>{const R=6371,r=Math.PI/180,x=Math.sin((c-a)*r/2),y=Math.sin((d-b)*r/2);return 2*R*Math.asin(Math.sqrt(x*x+Math.cos(a*r)*Math.cos(c*r)*y*y))};
const hm=min=>{min=Math.round(min);return min>=60?Math.floor(min/60)+' h '+String(min%60).padStart(2,'0'):min+' min'};
const ago=t=>{const m=Math.round((Date.now()-t)/60000);return m<1?'à l\'instant':m<60?'il y a '+m+' min':m<1440?'il y a '+Math.round(m/60)+' h':'il y a '+Math.round(m/1440)+' j'};

let B=(()=>{try{return JSON.parse(localStorage.getItem(KEY))||{}}catch(e){return{}}})();
B=Object.assign({view:'carte',f:{plug:'t2',pmin:0,free:false,dispo:false,h24:false,pmr:false},favs:{},notes:{},pub:[],trip:{from:null,to:null,p0:null,p1:15,pc:80},trips:[],obc:7.4,pprice:0.35,c:[46.128,3.43,13]},B);
B.f=Object.assign({plug:'t2',pmin:0,free:false,dispo:false,h24:false,pmr:false},B.f);
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(B))}catch(e){}};

const M={liveForm:false,liveEnd:false,tk:null,map:null,el:null,marks:null,line:null,me:null,stations:[],byId:{},dyn:{},loading:false,err:'',more:false,zoomOut:false,sel:null,seq:0,sug:[],sugFor:'',plan:null,planning:false,planErr:'',pubForm:false};

async function getJSON(u){const r=await fetch(u,{cache:'no-store'});if(!r.ok)throw new Error('HTTP '+r.status);return r.json()}

/* ---------- Données IRVE ---------- */
function boxURL(s,w,n,e,f){
  let u=API+STA+'/data/?page_size=200&columns='+COLS+'&consolidated_latitude__greater='+s.toFixed(5)+'&consolidated_latitude__less='+n.toFixed(5)+'&consolidated_longitude__greater='+w.toFixed(5)+'&consolidated_longitude__less='+e.toFixed(5);
  const col=PLUGS[f.plug]&&PLUGS[f.plug][1];if(col)u+='&'+col+'__exact=true';
  if(f.pmin)u+='&puissance_nominale__greater='+(f.pmin-0.01);
  if(f.free)u+='&gratuit__exact=true';
  return u;
}
async function fetchRows(url,pages){const rows=[];let more=false;for(let p=0;p<pages&&url;p++){const j=await getJSON(url);rows.push(...(j.data||[]));url=j.links&&j.links.next;more=!!url}return{rows,more}}
function group(rows,into){
  const map=into||{};
  for(const r of rows){
    const lat=+r.consolidated_latitude,lon=+r.consolidated_longitude;if(!isFinite(lat)||!isFinite(lon)||!lat)continue;
    const k=r.id_station_itinerance||(lat.toFixed(5)+','+lon.toFixed(5));
    let s=map[k];
    if(!s)s=map[k]={id:k,name:r.nom_station||r.nom_enseigne||'Borne de recharge',brand:r.nom_enseigne||'',op:r.nom_operateur||'',addr:r.adresse_station||'',lat,lon,i:r,pts:[]};
    if(r.id_pdc_itinerance&&s.pts.some(p=>p.id===r.id_pdc_itinerance))continue;
    let kw=+r.puissance_nominale||0;if(kw>1000)kw/=1000;
    s.pts.push({id:r.id_pdc_itinerance||'',kw,t2:!!r.prise_type_2,ccs:!!r.prise_type_combo_ccs,cha:!!r.prise_type_chademo,ef:!!r.prise_type_ef,au:!!r.prise_type_autre,cable:!!r.cable_t2_attache});
  }
  return map;
}
async function fetchDyn(ids){
  ids=[...new Set(ids.filter(Boolean))].filter(id=>!M.dyn[id]||Date.now()-M.dyn[id].at>120000);
  for(let i=0;i<ids.length;i+=60){
    const ch=ids.slice(i,i+60);
    try{
      const j=await getJSON(API+DYN+'/data/?page_size=200&columns=id_pdc_itinerance,etat_pdc,occupation_pdc,horodatage&id_pdc_itinerance__in='+ch.map(encodeURIComponent).join(','));
      for(const id of ch)M.dyn[id]={at:Date.now(),e:'',o:'',t:0};
      for(const r of j.data||[]){const t=Date.parse(String(r.horodatage||'').replace(' ','T'))||0,o=M.dyn[r.id_pdc_itinerance];if(o&&t>=o.t)Object.assign(o,{e:r.etat_pdc||'',o:r.occupation_pdc||'',t})}
    }catch(e){}
  }
}
function ptStatus(p){
  const d=M.dyn[p.id];if(!d||!d.t||Date.now()-d.t>86400000)return'inconnu';
  if(d.e==='hors_service')return'hs';
  if(d.o==='libre'&&d.e!=='inconnu')return'libre';
  if(d.o==='occupe'||d.o==='reserve')return'occupe';
  return'inconnu';
}
function stStatus(s){const a=s.pts.map(ptStatus);if(a.includes('libre'))return'libre';if(a.length&&a.every(x=>x==='hs'))return'hs';if(a.includes('occupe'))return'occupe';return'inconnu'}
function tarif(s){
  const i=s.i||{};if(i.gratuit)return{kwh:0,min:null,txt:'Gratuite'};
  const t=String(i.tarification||'').replace(/\s+/g,' '),num=x=>parseFloat(x.replace(',','.'));
  const k=[...t.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:€|eur(?:os?)?)\s*(?:TTC\s*)?(?:\/|par|le)\s*kwh/gi)].map(m=>num(m[1])).filter(v=>v>0&&v<3);
  const m=[...t.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:€|eur(?:os?)?)\s*(?:TTC\s*)?(?:\/|par|la)\s*(?:min|minute)/gi)].map(x=>num(x[1])).filter(v=>v>0&&v<2);
  return{kwh:k.length?Math.min(...k):null,kmax:k.length>1?Math.max(...k):null,min:m.length?Math.min(...m):null,txt:t};
}
function prixRef(s){const n=B.notes[s.id]||{},t=tarif(s);return n.price!=null?{v:n.price,own:true,t}:{v:t.kwh,own:false,t}}
const maxKw=s=>Math.max(0,...s.pts.map(p=>p.kw));
const freeCount=s=>s.pts.filter(p=>ptStatus(p)==='libre').length;
const is24=s=>/24\s*\/\s*7|24\s*h|00:00\s*-\s*(23:59|24:00)/i.test(s.i.horaires||'');
const isPmr=s=>/^(accessible|réservé)/i.test(s.i.accessibilite_pmr||'');
function visible(){
  const f=B.f;return M.stations.filter(s=>(!f.dispo||stStatus(s)==='libre')&&(!f.h24||is24(s))&&(!f.pmr||isPmr(s)));
}
function ref(){if(M.me)return M.me;const c=M.map?M.map.getCenter():{lat:B.c[0],lng:B.c[1]};return{lat:c.lat,lng:c.lng}}
const dist=s=>{const r=ref();return km(r.lat,r.lng,s.lat,s.lon)};

async function loadView(){
  if(!M.map)return;
  const z=M.map.getZoom(),b=M.map.getBounds(),seq=++M.seq;
  const c=M.map.getCenter();B.c=[+c.lat.toFixed(5),+c.lng.toFixed(5),z];save();
  if(z<11){M.zoomOut=true;M.stations=[];M.err='';drawMarks();paintList();return}
  M.zoomOut=false;M.loading=true;M.err='';paintList();
  try{
    const {rows,more}=await fetchRows(boxURL(b.getSouth(),b.getWest(),b.getNorth(),b.getEast(),B.f),3);
    if(seq!==M.seq)return;
    const g=group(rows);M.stations=Object.values(g);M.more=more;M.stations.forEach(s=>M.byId[s.id]=s);
    drawMarks();paintList();
    await fetchDyn(M.stations.flatMap(s=>s.pts.map(p=>p.id)));
    if(seq!==M.seq)return;
  }catch(e){if(seq===M.seq)M.err='Les bornes n\'ont pas pu être chargées. Vérifie ta connexion.'}
  if(seq===M.seq){M.loading=false;drawMarks();paintList()}
}

/* ---------- Carte ---------- */
let lfP=null;
function needLeaflet(){
  if(window.L)return Promise.resolve();
  return lfP||(lfP=new Promise((ok,ko)=>{const l=document.createElement('link');l.rel='stylesheet';l.href='vendor/leaflet/leaflet.css';document.head.appendChild(l);const s=document.createElement('script');s.src='vendor/leaflet/leaflet.js';s.onload=ok;s.onerror=()=>{lfP=null;ko()};document.head.appendChild(s)}));
}
function ensureMap(){
  const slot=document.getElementById('b-slot');if(!slot)return;
  if(!M.el){M.el=document.createElement('div');M.el.className='bmap';M.el.setAttribute('role','application');M.el.setAttribute('aria-label','Carte des bornes de recharge')}
  if(M.el.parentNode!==slot)slot.appendChild(M.el);
  needLeaflet().then(()=>{
    if(!M.map){
      M.map=L.map(M.el,{zoomControl:false,attributionControl:true,minZoom:5,maxZoom:18}).setView([B.c[0],B.c[1]],B.c[2]||13);
      L.tileLayer(TILES,{maxZoom:18,attribution:'© IGN · Bornes : data.gouv.fr (IRVE)'}).addTo(M.map);
      L.control.zoom({position:'bottomright'}).addTo(M.map);
      M.map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
      M.marks=L.layerGroup().addTo(M.map);
      let t;M.map.on('moveend',()=>{clearTimeout(t);t=setTimeout(()=>{if(B.view==='carte')loadView()},450)});
      M.map.on('click',()=>{if(M.sel){M.sel=null;drawMarks();paintList()}});
      if(!M.me&&!B.located){B.located=1;save();locate(true)}else loadView();
    }
    setTimeout(()=>{M.map.invalidateSize();if(B.view==='trajet'&&M.plan&&!M.line)drawPlan()},30);
  }).catch(()=>{slot.innerHTML='<p class="note" style="padding:16px">La carte n\'a pas pu se charger. Vérifie ta connexion.</p>'});
}
function drawMarks(){
  if(!M.marks||!window.L)return;M.marks.clearLayers();
  const list=B.view==='trajet'&&M.plan?M.plan.stations:visible();
  for(const s of list){
    const st=stStatus(s),k=maxKw(s),sel=M.sel===s.id,stop=M.plan&&M.plan.stops.some(x=>x.s.id===s.id)&&B.view==='trajet';
    const ic=L.divIcon({className:'',iconSize:[36,36],iconAnchor:[18,34],html:'<span class="bm'+(sel?' sel':'')+(stop?' stop':'')+'" style="--c:'+ST[st][2]+'"><b>'+(k?Math.round(k):'?')+'</b></span>'});
    L.marker([s.lat,s.lon],{icon:ic,keyboard:true,title:s.name+' · '+ST[st][0],alt:s.name}).on('click',()=>select(s.id,false)).addTo(M.marks);
  }
  if(M.me)L.circleMarker([M.me.lat,M.me.lng],{radius:7,color:'#fff',weight:3,fillColor:'#2563eb',fillOpacity:1}).addTo(M.marks);
}
function select(id,fly){
  const s=M.byId[id]||(B.favs[id]&&favStation(id));if(!s)return;M.byId[id]=s;M.sel=id;
  if(fly&&M.map)M.map.setView([s.lat,s.lon],Math.max(M.map.getZoom(),15));
  drawMarks();paintList();fetchDyn(s.pts.map(p=>p.id)).then(()=>{if(M.sel===id){drawMarks();paintList()}});
  setTimeout(()=>{const d=document.getElementById('b-detail');if(d)d.scrollIntoView({behavior:'smooth',block:'nearest'})},60);
}
function getPos(){
  return new Promise((ok,ko)=>{if(!navigator.geolocation)return ko(new Error('none'));
    navigator.geolocation.getCurrentPosition(p=>{M.me={lat:p.coords.latitude,lng:p.coords.longitude};ok(M.me)},ko,{enableHighAccuracy:true,timeout:10000,maximumAge:60000})});
}
function locate(quiet){
  getPos().then(me=>{if(M.map)M.map.setView([me.lat,me.lng],14);drawMarks();paintList()})
    .catch(()=>{if(!quiet)VB().toast('Position refusée. Autorise la localisation pour Voltia dans les réglages du site, dans Chrome.')});
}

/* ---------- Recherche d'adresse ---------- */
let sugT;
function suggest(q,forWhat){
  clearTimeout(sugT);M.sugFor=forWhat;
  if(q.trim().length<3){M.sug=[];paintSug();return}
  sugT=setTimeout(async()=>{try{const j=await getJSON(GEO+'?q='+encodeURIComponent(q)+'&limit=5&autocomplete=1');M.sug=(j.features||[]).map(f=>({label:f.properties.label+(f.properties.type==='municipality'&&f.properties.postcode?' ('+f.properties.postcode+')':''),lat:f.geometry.coordinates[1],lon:f.geometry.coordinates[0]}))}catch(e){M.sug=[]}paintSug()},300);
}
function paintSug(){const el=document.getElementById('b-sug-'+M.sugFor);if(el)el.innerHTML=M.sug.map((s,i)=>'<button class="bsug" data-b="sug" data-v="'+i+'">'+esc(s.label)+'</button>').join('')}

/* ---------- Fiche d'une borne ---------- */
function favStation(id){const f=B.favs[id];return f&&{id,name:f.name,brand:f.brand||'',op:'',addr:f.addr||'',lat:f.lat,lon:f.lon,i:f.i||{},pts:f.pts||[]}}
function chargeTime(s,from,to){
  const S=VB().S,need=Math.max(0,(to-from)/100*S.cap/VB().EFF),k=Math.min(maxKw(s)||B.obc,B.obc);return{kwh:need,min:need/Math.max(.5,k)*60,k};
}
function plugsTxt(p){return[p.t2&&'Type 2'+(p.cable?' (câble attaché)':''),p.ccs&&'Combo CCS',p.cha&&'CHAdeMO',p.ef&&'Domestique',p.au&&'Autre'].filter(Boolean).join(', ')||'Prise non précisée'}
function detailHTML(s){
  const S=VB().S,i=s.i||{},st=stStatus(s),fav=!!B.favs[s.id],n=B.notes[s.id]||{},p0=B.trip.p0==null?Math.round(VB().estPct()):B.trip.p0;
  const ct=chargeTime(s,Math.min(p0,79),80),price=prixRef(s).v;
  const yes=(v,t)=>v?'<span class="bbad ok">'+t+'</span>':'';
  const tel=String(i.telephone_operateur||'').replace(/[^\d+]/g,''),mail=/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(i.contact_operateur||'')?i.contact_operateur:'';
  const pts=s.pts.map((p,ix)=>{const ps=ptStatus(p),d=M.dyn[p.id];return'<li><span class="bdot" style="--c:'+ST[ps][1]+'"></span><div><b>Point '+(ix+1)+' · '+nf(p.kw,p.kw%1?1:0)+' kW</b><small>'+esc(plugsTxt(p))+'</small></div><span class="bps" style="color:'+ST[ps][1]+'">'+ST[ps][0]+(d&&d.t&&ps!=='inconnu'?'<small>'+ago(d.t)+'</small>':'')+'</span></li>'}).join('');
  const stars=[1,2,3,4,5].map(k=>'<button class="bstar'+((n.stars||0)>=k?' on':'')+'" data-b="star" data-v="'+k+'" aria-label="'+k+' étoile'+(k>1?'s':'')+'">★</button>').join('');
  return`<section class="card bdet" id="b-detail" aria-live="polite">
  <div class="bdet-h"><div><h3>${esc(s.name)}</h3><p class="note">${esc([s.brand,s.op].filter((v,k,a)=>v&&a.indexOf(v)===k).join(' · '))}</p></div>
   <button class="bfav${fav?' on':''}" data-b="fav" aria-pressed="${fav}" aria-label="${fav?'Retirer des favoris':'Ajouter aux favoris'}">★</button></div>
  <p class="bst" style="color:${ST[st][1]}"><span class="bdot" style="--c:${ST[st][1]}"></span>${ST[st][0]}${st==='libre'?' · '+freeCount(s)+' sur '+s.pts.length:''} · ${nf(dist(s),1)} km</p>
  <p class="baddr">${esc(s.addr)}</p>
  ${prixHTML(s,ct)}
  <div class="bbads">${yes(i.gratuit,'Gratuite')}${!i.gratuit?'<span class="bbad">Payante</span>':''}${yes(is24(s),'24 h/24')}${yes(isPmr(s),'Accès PMR')}${yes(i.reservation,'Réservable')}${yes(i.paiement_cb,'Carte bancaire')}</div>
  <div class="bgo"><a class="cta bgo1" href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}&travelmode=driving" target="_blank" rel="noopener">Y aller</a><a class="bgo2" href="https://waze.com/ul?ll=${s.lat},${s.lon}&navigate=yes" target="_blank" rel="noopener">Waze</a><button class="bgo2" data-b="share">Partager</button></div>
  <h4>Points de charge</h4><ul class="bpts">${pts}</ul>
  <div class="bcalc"><b>Recharge de ${Math.min(p0,79)} à 80 %</b><span>${nf(ct.kwh,1)} kWh · environ ${hm(ct.min)} à ${nf(ct.k,1)} kW${price!=null?' · '+nf(ct.kwh*price,2)+' €':''}</span>
   <small>Ta voiture charge au plus à ${nf(B.obc,1)} kW sur ces bornes${maxKw(s)>B.obc?', même si la borne va plus vite':''}.</small></div>
  <dl class="binfo">
   <dt>Tarif</dt><dd>${i.gratuit?'Gratuit':esc(i.tarification||'Non communiqué par l\'opérateur')}</dd>
   <dt>Ton prix</dt><dd><label class="bprice"><input class="field num" id="b-price" type="number" inputmode="decimal" step="0.01" min="0" value="${n.price!=null?n.price:''}" placeholder="0,35"> €/kWh</label></dd>
   <dt>Paiement</dt><dd>${esc([i.paiement_cb&&'Carte bancaire',i.paiement_acte&&'Sans abonnement',i.paiement_autre&&'Badge ou appli'].filter(Boolean).join(', ')||'Non précisé')}</dd>
   <dt>Horaires</dt><dd>${esc(i.horaires||'Non précisés')}</dd>
   <dt>Accès</dt><dd>${esc([i.condition_acces,i.implantation_station].filter(Boolean).join(' · ')||'Non précisé')}</dd>
   <dt>Gabarit</dt><dd>${esc(i.restriction_gabarit||'Non précisé')}</dd>
   <dt>Mise à jour</dt><dd>${esc(i.date_maj||'—')}</dd>
  </dl>
  <h4>Ton avis</h4><div class="bstars" role="group" aria-label="Ta note">${stars}</div>
  <textarea class="field bnote" id="b-note" rows="2" maxlength="400" placeholder="Note pour toi : accès, câble, piège à éviter…">${esc(n.text||'')}</textarea>
  ${B.live?'':M.liveForm?liveFormHTML(s):'<button class="cta bwide" data-b="liveform">Je branche ici</button>'}
  ${M.pubForm?pubFormHTML(s,ct,price):'<button class="b-no bwide" data-b="pubopen">J\'ai déjà rechargé ici</button>'}
  <a class="bgo2" href="https://play.google.com/store/search?q=${encodeURIComponent((s.brand||s.op||'recharge').slice(0,40))}&c=apps" target="_blank" rel="noopener">Appli de l'opérateur (${esc((s.brand||s.op||'recharge').slice(0,24))})</a>
  <div class="bgo">${tel?'<a class="bgo2" href="tel:'+esc(tel)+'">Appeler l\'opérateur</a>':''}${mail?'<a class="bgo2" href="mailto:'+esc(mail)+'?subject='+encodeURIComponent('Borne '+(s.pts[0]&&s.pts[0].id||s.id)+' : problème')+'">Signaler un problème</a>':''}</div>
  </section>`;
}
function prixHTML(s,ct){
  const P=prixRef(s),S=VB().S,t=P.t,home=ct.kwh*S.tariff;
  if(P.v==null&&t.min==null)return'<div class="bprix unk"><b>Prix non communiqué</b><span>Demande-le sur l\'écran de la borne avant de brancher, puis note-le plus bas (« Ton prix »).</span></div>';
  const big=P.v==null?nf(t.min,2)+' €/min':P.v===0?'Gratuit':nf(P.v,2)+' €/kWh';
  const sub=[P.own?'ton prix noté':'prix annoncé par l\'opérateur',!P.own&&t.kmax?'jusqu\'à '+nf(t.kmax,2)+' € selon le paiement':'',P.v!=null&&t.min?'+ '+nf(t.min,2)+' €/min':''].filter(Boolean).join(' · ');
  const cost=P.v!=null?ct.kwh*P.v+(t.min?t.min*ct.min:0):null;
  return'<div class="bprix"><span class="bprix-l">Avant de brancher</span><b class="num">'+big+'</b><span>'+sub+'</span>'+(cost!=null?'<span class="bprix-c">Ta recharge ('+nf(ct.kwh,1)+' kWh) ≈ <b>'+nf(cost,2)+' €</b> · '+nf(home,2)+' € à la maison</span>':'')+'</div>';
}
/* ---------- Suivi estimé d'une recharge publique ---------- */
function liveCalc(L){
  const S=VB().S,E=VB().EFF,h=Math.max(0,(Date.now()-L.start)/3600000);
  const need=Math.max(0,(L.to-L.p0)/100*S.cap/E),full=Math.max(0,(100-L.p0)/100*S.cap/E);
  const kwh=Math.min(full,L.kw*h),pct=Math.min(100,L.p0+kwh*E/S.cap*100),min=h*60;
  const tTo=L.start+need/Math.max(.5,L.kw)*3600000;
  const eur=L.price!=null?kwh*L.price+(L.pmin?L.pmin*min:0):null;
  return{kwh,pct,min,tTo,eur,done:Date.now()>=tTo};
}
const hhmm=t=>new Date(t).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
function liveHTML(compact){
  const L=B.live;if(!L)return'';const c=liveCalc(L),prog=Math.min(100,Math.max(0,(c.pct-L.p0)/Math.max(1,L.to-L.p0)*100));
  const state=c.done?'<b class="blv-ok">'+L.to+' % atteint, d\'après l\'estimation.</b> Vérifie sur le tableau de bord, puis débranche pour éviter les frais d\'occupation.':L.to+' % vers <b>'+hhmm(c.tTo)+'</b>';
  if(compact)return'<a class="card blive blv-home" href="#bornes" aria-label="Recharge publique en cours"><span class="blv-l">Borne publique · suivi estimé</span><div class="blv-row"><b class="num">≈ '+nf(c.pct)+' %</b><span>'+esc(L.name)+'</span></div><div class="blv-bar"><i style="width:'+prog+'%"></i></div><span class="blv-s">'+state+'</span></a>';
  return`<section class="card blive" id="b-live" aria-live="polite"><span class="blv-l">Recharge en cours · suivi estimé</span>
  <div class="blv-row"><b class="num">≈ ${nf(c.pct)} %</b><span>${esc(L.name)}</span></div>
  <div class="blv-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(prog)}"><i style="width:${prog}%"></i></div>
  <p class="blv-s">${state}</p>
  <p class="blv-n">${hm(c.min)} branchée · ≈ ${nf(c.kwh,1)} kWh${c.eur!=null?' · ≈ '+nf(c.eur,2)+' €':''} · ${nf(L.kw,1)} kW</p>
  ${L.rem?'<p class="blv-n">Rappels sur ton téléphone : '+L.to+' % vers '+hhmm(c.tTo)+(L.idle?', puis libérer la place vers '+hhmm(c.tTo+L.idle*60000):'')+'.</p>':''}
  ${M.liveEnd?`<div class="bpub"><label>Énergie<input class="field num" id="b-lkwh" type="number" inputmode="decimal" step="0.1" min="0" value="${c.kwh.toFixed(1)}"> kWh</label><label>Payé<input class="field num" id="b-leur" type="number" inputmode="decimal" step="0.01" min="0" value="${c.eur!=null?c.eur.toFixed(2):''}"> €</label><p class="note">Corrige avec le reçu de l'opérateur si tu l'as.</p><div class="two"><button class="b-no" data-b="liveback">Retour</button><button class="cta" data-b="livesave">Enregistrer le ticket</button></div></div>`:`<div class="two"><button class="b-no" data-b="livecancel">Annuler le suivi</button><button class="cta" data-b="liveend">J'ai débranché</button></div>`}
  <p class="note">Voltia ne peut pas piloter une borne publique : démarre et arrête avec l'appli ou la carte de l'opérateur. Le pourcentage est calculé, pas lu dans la voiture.</p></section>`;
}
function liveFormHTML(s){
  const p0=Math.round(VB().estPct()),st=VB().S;
  return`<div class="bpub blvf"><b>Suivre cette recharge</b><label>Batterie maintenant<input class="field num" id="b-lp0" type="number" inputmode="numeric" min="0" max="99" value="${p0}"> %</label><label>Objectif<input class="field num" id="b-lto" type="number" inputmode="numeric" min="10" max="100" value="${st.target||80}"> %</label>
  <label>Rappel pour libérer la place<select id="b-lidle" class="field"><option value="0">Non</option><option value="10" selected>10 min après</option><option value="30">30 min après</option><option value="60">1 h après</option></select></label>
  <div class="two"><button class="b-no" data-b="liveformno">Annuler</button><button class="cta" data-b="livestart">Démarrer le suivi</button></div></div>`;
}
async function liveReminders(){
  const L=B.live;let items=[];
  if(L){const c=liveCalc(L);if(!c.done){items.push({at:c.tTo,title:'Recharge : '+L.to+' % (estimé)',body:L.name.slice(0,60)+' : vérifie le tableau de bord et arrête la charge dans l\'appli de l\'opérateur.'});}
    if(L.idle&&c.tTo+L.idle*60000>Date.now())items.push({at:c.tTo+L.idle*60000,title:'Libère la place',body:'Pense à débrancher et déplacer la voiture, pour éviter les frais d\'occupation.'});}
  try{await VB().relay('set_pub_reminders',{items});if(L){L.rem=items.length>0;save()}return true}
  catch(e){if(L){L.rem=false;save();VB().toast('Rappels indisponibles ('+e.message+'). Le suivi reste visible dans Voltia.')}return false}
}
function liveRefresh(){
  if(!B.live)return;
  document.querySelectorAll('.blive').forEach(el=>{if(M.liveEnd&&el.id==='b-live')return;const h=el.classList.contains('blv-home')?liveHTML(true):liveHTML(false);const t=document.createElement('div');t.innerHTML=h.trim();el.replaceWith(t.firstChild)});
}
setInterval(liveRefresh,30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)liveRefresh()});

function pubFormHTML(s,ct,price){
  return`<div class="bpub"><label>Énergie<input class="field num" id="b-pkwh" type="number" inputmode="decimal" step="0.1" min="0" value="${nf(ct.kwh,1).replace(',','.')}"> kWh</label><label>Payé<input class="field num" id="b-peur" type="number" inputmode="decimal" step="0.01" min="0" value="${price!=null?(ct.kwh*price).toFixed(2):''}"> €</label>
  <div class="two"><button class="b-no" data-b="pubcancel">Annuler</button><button class="cta" data-b="pubsave">Enregistrer</button></div></div>`;
}

/* ---------- Planificateur de trajet ---------- */
function decode(str){let i=0,lat=0,lng=0;const out=[];while(i<str.length){for(const k of[0,1]){let b,sh=0,r=0;do{b=str.charCodeAt(i++)-63;r|=(b&31)<<sh;sh+=5}while(b>=32);const d=r&1?~(r>>1):r>>1;if(k)lng+=d;else lat+=d}out.push([lat/1e5,lng/1e5])}return out}
async function plan(){
  const T=B.trip,S=VB().S;M.planErr='';
  if(!T.to){M.planErr='Choisis une arrivée.';paint();return}
  let from=T.from;
  if(!from){if(!M.me){try{await getPos()}catch(e){M.planErr='Autorise ta position, ou choisis un autre départ.';paint();return}}from={label:'Ma position',lat:M.me.lat,lon:M.me.lng}}
  M.planning=true;M.plan=null;paint();
  try{
    const r=await getJSON(ROUTE+'?resource=bdtopo-osrm&profile=car&optimization=fastest&getSteps=false&geometryFormat=polyline&distanceUnit=kilometer&timeUnit=minute&start='+from.lon+','+from.lat+'&end='+T.to.lon+','+T.to.lat);
    const line=decode(r.geometry),cum=[0];for(let k=1;k<line.length;k++)cum.push(cum[k-1]+km(line[k-1][0],line[k-1][1],line[k][0],line[k][1]));
    const D=+r.distance||cum[cum.length-1],step=Math.max(8,D/36),samples=[];
    for(let d=0,k=0;d<=D;d+=step){while(k<cum.length-1&&cum[k]<d)k++;samples.push(line[k])}
    const g={};
    for(let k=0;k<samples.length;k+=6){
      await Promise.all(samples.slice(k,k+6).map(([la,lo])=>fetchRows(boxURL(la-.03,lo-.045,la+.03,lo+.045,{plug:B.f.plug,pmin:B.f.pmin,free:false}),1).then(x=>group(x.rows,g)).catch(()=>{})));
    }
    const sts=Object.values(g).map(s=>{let best=1e9,bk=0;for(let k=0;k<line.length;k+=Math.max(1,Math.floor(line.length/1500))){const d=km(s.lat,s.lon,line[k][0],line[k][1]);if(d<best){best=d;bk=k}}s.off=best;s.at=cum[bk]/cum[cum.length-1]*D;return s}).filter(s=>s.off<=4);
    sts.forEach(s=>M.byId[s.id]=s);
    const p0=T.p0==null?Math.round(VB().estPct()):T.p0,res=Math.max(5,T.p1),pc=Math.max(res+10,T.pc||80);
    const rng=p=>p/100*S.cap/Math.max(5,S.ecoKwh)*100;
    let pos=0,p=p0;const stops=[];
    while(pos+rng(p-res)<D&&stops.length<8){
      const reach=pos+rng(p-res);
      const cand=sts.filter(s=>s.at>pos+5&&s.at<=reach&&s.at>=reach-30&&stStatus(s)!=='hs');
      if(!cand.length)break;
      cand.sort((a,b)=>(Math.min(maxKw(b),B.obc)-Math.min(maxKw(a),B.obc))||(b.at-a.at)||(a.off-b.off));
      const s=cand[0],arr=p-(s.at-pos)/rng(100)*100,to=Math.min(pc,Math.ceil(res+(D-s.at)/rng(100)*100+3)),ct=chargeTime(s,arr,to);
      stops.push({s,arr:Math.max(0,arr),to,ct});pos=s.at;p=to;
    }
    const arrive=p-(D-pos)/rng(100)*100,elecKm=Math.min(D,pos+rng(Math.max(0,p)));
    const petrolKm=Math.max(0,D-elecKm),L=petrolKm*S.ecoL/100;
    const e0=Math.min(D,rng(Math.max(0,p0-5))),L0=Math.max(0,D-e0)*S.ecoL/100;
    M.plan={L0,e0,from,to:T.to,D,min:+r.duration||0,line,stations:sts,stops,arrive,petrolKm,L,eur:L*S.ecoP+stops.reduce((a,x)=>a+x.ct.kwh*(B.notes[x.s.id]&&B.notes[x.s.id].price!=null?B.notes[x.s.id].price:B.pprice),0),p0};
    fetchDyn(sts.flatMap(s=>s.pts.map(q=>q.id))).then(()=>{if(B.view==='trajet'){drawMarks();paint()}});
  }catch(e){M.planErr='Le trajet n\'a pas pu être calculé. Vérifie la connexion et l\'adresse.'}
  M.planning=false;paint();
}
function drawPlan(){
  if(!M.map||!window.L)return;
  if(M.line){M.line.remove();M.line=null}
  if(B.view==='trajet'&&M.plan){M.line=L.polyline(M.plan.line,{color:getComputedStyle(document.documentElement).getPropertyValue('--accent-text').trim()||'#015D42',weight:5,opacity:.85}).addTo(M.map);M.map.fitBounds(M.line.getBounds(),{padding:[24,24]})}
  drawMarks();
}
function planHTML(){
  const P=M.plan,T=B.trip;if(M.planning)return'<p class="note bload">Calcul du trajet et recherche des bornes sur la route…</p>';
  if(M.planErr)return'<p class="note berr">'+esc(M.planErr)+'</p>';
  if(!P)return'';
  const chMin=P.stops.reduce((a,x)=>a+x.ct.min,0);
  const stops=P.stops.map((x,k)=>'<button class="brow" data-b="sel" data-v="'+esc(x.s.id)+'"><span class="bnum">'+(k+1)+'</span><div><b>'+esc(x.s.name)+'</b><small>km '+nf(x.s.at)+' · arrivée '+nf(x.arr)+' % · '+nf(maxKw(x.s),0)+' kW · '+ST[stStatus(x.s)][0]+'</small><small>Recharge jusqu\'à '+x.to+' % : '+hm(x.ct.min)+'</small></div></button>').join('');
  return`<section class="card"><div class="bsum"><div><b class="num">${nf(P.D)} km</b><span>${hm(P.min)} de route${chMin?' + '+hm(chMin)+' de recharge':''}</span></div><div><b class="num">${nf(Math.max(0,P.arrive))} %</b><span>à l'arrivée</span></div></div>
  ${P.stops.length?'<p class="bcmp"><b>Sans t\'arrêter</b> : '+nf(P.e0)+' km en électrique, puis le moteur essence ('+nf(P.L0,1)+' L, '+nf(P.L0*VB().S.ecoP,2)+' €). Les arrêts ci-dessous gardent le trajet en électrique.</p>':''}
  <p class="note">Avec les arrêts : ${P.petrolKm>0.5?'Le moteur essence prend le relais sur environ '+nf(P.petrolKm)+' km ('+nf(P.L,1)+' L).':'Tout le trajet en électrique.'} Coût estimé : ${nf(P.eur,2)} €. ${P.stations.length} bornes compatibles trouvées le long de la route.</p>
  ${stops?'<h4>Arrêts conseillés</h4><div class="blist">'+stops+'</div>':P.petrolKm>0.5?'<p class="note">Aucune borne compatible au bon endroit : le trajet se termine à l\'essence.</p>':''}
  <div class="two"><button class="b-no" data-b="tripsave">Enregistrer</button><button class="cta" data-b="tripshare">Partager</button></div>
  <p class="note">Estimation : la consommation (${nf(VB().S.ecoKwh,1)} kWh/100 km, réglable dans Réglages) varie avec la vitesse, le froid et le chauffage.</p></section>`;
}

/* ---------- Écrans ---------- */
function filtersHTML(){
  const f=B.f,chip=(k,on,lab)=>'<button class="bchip'+(on?' on':'')+'" data-b="flt" data-v="'+k+'" aria-pressed="'+on+'">'+lab+'</button>';
  return`<div class="bchips" role="group" aria-label="Filtres">
   <label class="bsel"><span class="sr">Prise</span><select id="b-plug">${Object.entries(PLUGS).map(([k,v])=>'<option value="'+k+'"'+(f.plug===k?' selected':'')+'>'+v[0]+(k==='t2'?' (ta voiture)':'')+'</option>').join('')}</select></label>
   <label class="bsel"><span class="sr">Puissance</span><select id="b-pmin">${POW.map(([k,v])=>'<option value="'+k+'"'+(f.pmin===k?' selected':'')+'>'+v+'</option>').join('')}</select></label>
   ${chip('dispo',f.dispo,'Libre maintenant')}${chip('free',f.free,'Gratuite')}${chip('h24',f.h24,'24 h/24')}${chip('pmr',f.pmr,'Accès PMR')}</div>`;
}
function listHTML(){
  if(M.zoomOut)return'<p class="note">Rapproche la carte pour voir les bornes.</p>';
  if(M.err)return'<p class="note berr">'+esc(M.err)+' <button class="blink" data-b="reload">Réessayer</button></p>';
  const v=visible().sort((a,b)=>dist(a)-dist(b)),fr=v.filter(s=>stStatus(s)==='libre').length;
  const head='<p class="bcount" aria-live="polite">'+(M.loading&&!v.length?'Recherche des bornes…':v.length+' borne'+(v.length>1?'s':'')+' · '+fr+' libre'+(fr>1?'s':'')+(M.more?' · zoome pour tout voir':''))+'</p>';
  const sel=M.sel&&M.byId[M.sel]?detailHTML(M.byId[M.sel]):'';
  const rows=v.slice(0,40).map(s=>{const st=stStatus(s);return'<button class="brow'+(M.sel===s.id?' cur':'')+'" data-b="sel" data-v="'+esc(s.id)+'"><span class="bdot" style="--c:'+ST[st][1]+'"></span><div><b>'+esc(s.name)+'</b><small>'+nf(dist(s),1)+' km · '+nf(maxKw(s),maxKw(s)%1?1:0)+' kW · '+s.pts.length+' point'+(s.pts.length>1?'s':'')+(s.i.gratuit?' · gratuite':'')+'</small></div><span class="bps" style="color:'+ST[st][1]+'">'+ST[st][0]+'</span></button>'}).join('');
  return head+sel+(v.length?'<div class="blist">'+rows+'</div>':(M.loading?'':'<p class="note">Aucune borne avec ces filtres ici.</p>'));
}
function searchHTML(id,ph,val){return'<div class="bsearch"><input class="field" id="b-q-'+id+'" type="search" autocomplete="off" enterkeyhint="search" placeholder="'+ph+'" value="'+esc(val||'')+'" aria-label="'+ph+'"><div class="bsugs" id="b-sug-'+id+'"></div></div>'}
function inner(){
  const segs=[['carte','Carte'],['trajet','Trajet'],['favoris','Favoris'],['carnet','Carnet']];
  let h=liveHTML(false)+'<div class="toggles seg" role="group" aria-label="Bornes">'+segs.map(([k,l])=>'<button data-b="view" data-v="'+k+'" aria-pressed="'+(B.view===k)+'">'+l+'</button>').join('')+'</div>';
  if(B.view==='carte'){
    h+='<div class="brow2">'+searchHTML('map','Ville, adresse…')+'<button class="bme" data-b="me" aria-label="Autour de moi"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="8"/></svg></button></div>'+filtersHTML()+'<div class="bslot" id="b-slot"></div><div id="b-list">'+listHTML()+'</div>';
  }else if(B.view==='trajet'){
    const T=B.trip,p0=T.p0==null?Math.round(VB().estPct()):T.p0;
    h+=`<section class="card bform"><label class="bl">Départ</label>${T.from?'<p class="bpick">'+esc(T.from.label)+' <button class="blink" data-b="fromme">Ma position</button></p>':'<p class="bpick">Ma position</p>'}${searchHTML('from','Autre départ…','')}
    <label class="bl">Arrivée</label>${T.to?'<p class="bpick"><b>'+esc(T.to.label)+'</b></p>':''}${searchHTML('to','Où vas-tu ?','')}
    <div class="b3"><label>Batterie au départ<span><input class="field num" id="b-p0" type="number" inputmode="numeric" min="0" max="100" value="${p0}"> %</span></label><label>Garder au moins<span><input class="field num" id="b-p1" type="number" inputmode="numeric" min="5" max="60" value="${T.p1}"> %</span></label><label>Recharger jusqu'à<span><input class="field num" id="b-pc" type="number" inputmode="numeric" min="30" max="100" value="${T.pc||80}"> %</span></label></div>
    <button class="cta bwide" data-b="plan"${M.planning?' disabled':''}>Calculer le trajet</button></section>${planHTML()}<div class="bslot" id="b-slot"></div>${M.sel&&M.byId[M.sel]?detailHTML(M.byId[M.sel]):''}${tripsHTML()}`;
  }else if(B.view==='favoris'){
    const ids=Object.keys(B.favs);
    h+=ids.length?'<div class="blist">'+ids.map(id=>{const s=M.byId[id]||favStation(id),st=stStatus(s);return'<button class="brow" data-b="favgo" data-v="'+esc(id)+'"><span class="bdot" style="--c:'+ST[st][1]+'"></span><div><b>'+esc(s.name)+'</b><small>'+esc(s.addr)+'</small>'+(B.notes[id]&&B.notes[id].stars?'<small>'+'★'.repeat(B.notes[id].stars)+'</small>':'')+'</div><span class="bps" style="color:'+ST[st][1]+'">'+ST[st][0]+'</span></button>'}).join('')+'</div><button class="b-no bwide" data-b="favref">Actualiser la disponibilité</button>':'<p class="note">Touche l\'étoile d\'une borne pour la retrouver ici, avec sa disponibilité.</p>';
  }else{
    const now=new Date(),mk=d=>d.getFullYear()+'-'+d.getMonth(),mm=B.pub.filter(x=>mk(new Date(x.t))===mk(now)),yy=B.pub.filter(x=>new Date(x.t).getFullYear()===now.getFullYear());
    const sum=a=>[a.reduce((s,x)=>s+x.kwh,0),a.reduce((s,x)=>s+x.eur,0)];const [mk1,me1]=sum(mm),[yk,ye]=sum(yy);
    h+=`<section class="card bsum"><div><b class="num">${nf(me1,2)} €</b><span>ce mois · ${nf(mk1,1)} kWh</span></div><div><b class="num">${nf(ye,2)} €</b><span>cette année · ${nf(yk,1)} kWh</span></div></section>
    <label class="bl" for="b-pp">Prix moyen des bornes publiques (pour les trajets)</label><p class="bpick"><input class="field num" id="b-pp" type="number" inputmode="decimal" step="0.01" min="0" value="${B.pprice}" style="width:96px"> €/kWh · voiture : <select id="b-obc"><option value="3.7"${B.obc===3.7?' selected':''}>3,7 kW</option><option value="7.4"${B.obc===7.4?' selected':''}>7,4 kW</option><option value="11"${B.obc===11?' selected':''}>11 kW</option></select></p>
    ${B.pub.length?'<div class="blist">'+B.pub.slice().sort((a,b)=>b.t-a.t).map(ticketHTML).join('')+'</div>':'<p class="note">Tes recharges sur bornes publiques s\'ajoutent ici depuis la fiche d\'une borne (« J\'ai rechargé ici »). Les charges à la maison restent dans Historique.</p>'}`;
  }
  return h+'<p class="note bsrc">Bornes de France : base nationale IRVE (data.gouv.fr), disponibilité quand l\'opérateur la publie. Fond de carte et trajets : IGN.</p>';
}
function ticketHTML(x){
  const eff=x.kwh?x.eur/x.kwh:0,home=x.kwh*(x.home!=null?x.home:VB().S.tariff),exp=x.ann!=null?x.kwh*x.ann:null,gap=exp!=null?x.eur-exp:null;
  const verdict=gap==null?'<span class="btk-v">Pas de prix annoncé pour comparer</span>':Math.abs(gap)<=Math.max(0.1,exp*0.03)?'<span class="btk-v ok">✓ Conforme au prix '+(x.own?'noté':'annoncé')+'</span>':gap>0?'<span class="btk-v ko">Payé '+nf(gap,2)+' € de plus que prévu</span>':'<span class="btk-v ok">Payé '+nf(-gap,2)+' € de moins que prévu</span>';
  const d=new Date(x.t),open=M.tk===x.t;
  return'<div class="btk'+(open?' open':'')+'"><button class="btk-h" data-b="tk" data-v="'+x.t+'" aria-expanded="'+open+'"><div><b>'+esc(x.name)+'</b><small>'+d.toLocaleDateString('fr-FR',{day:'numeric',month:'short',year:'numeric'})+' · '+nf(x.kwh,1)+' kWh</small></div><b class="num">'+nf(x.eur,2)+' €</b></button>'+
   (open?'<dl class="btk-b"><dt>Énergie</dt><dd>'+nf(x.kwh,2)+' kWh</dd><dt>Payé</dt><dd>'+nf(x.eur,2)+' €</dd><dt>Prix réel</dt><dd>'+nf(eff,3)+' €/kWh</dd><dt>Prix '+(x.own?'noté':'annoncé')+'</dt><dd>'+(x.ann!=null?nf(x.ann,2)+' €/kWh → '+nf(exp,2)+' €':'—')+'</dd><dt>À la maison</dt><dd>'+nf(home,2)+' € ('+nf(x.eur-home,2)+' € d\'écart)</dd></dl>'+verdict+'<div class="bgo"><button class="bgo2" data-b="tkshare" data-v="'+x.t+'">Partager le ticket</button><button class="blink" data-b="pubdel" data-v="'+x.t+'">Supprimer</button></div>':verdict)+'</div>';
}
function tripsHTML(){
  if(!B.trips.length)return'';
  return'<h4 class="bh4">Trajets enregistrés</h4><div class="blist">'+B.trips.map((t,k)=>'<div class="brow"><div><b>'+esc(t.from.label)+' → '+esc(t.to.label)+'</b><small>'+nf(t.D)+' km · '+t.n+' arrêt'+(t.n>1?'s':'')+'</small></div><button class="blink" data-b="tripload" data-v="'+k+'">Ouvrir</button><button class="blink" data-b="tripdel" data-v="'+k+'" aria-label="Supprimer">✕</button></div>').join('')+'</div>';
}
function paint(){const r=document.getElementById('b-root');if(!r)return;const y=document.getElementById('view').scrollTop;r.innerHTML=inner();after();document.getElementById('view').scrollTop=y}
function paintList(){const l=document.getElementById('b-list');if(l&&B.view==='carte')l.innerHTML=listHTML();else if(B.view!=='carte')paint()}
function after(){if(B.view==='carte'||B.view==='trajet')ensureMap();if(M.map){if(B.view==='carte'&&M.line){M.line.remove();M.line=null}drawMarks()}}

/* ---------- Évènements ---------- */
function share(title,text,url){
  if(navigator.share)navigator.share({title,text,url}).catch(()=>{});
  else{try{navigator.clipboard.writeText(text+' '+url);VB().toast('Lien copié.')}catch(e){VB().toast(url)}}
}
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-b]');if(!el)return;
  const a=el.dataset.b,v=el.dataset.v,s=M.sel&&M.byId[M.sel];
  if(a==='view'){B.view=v;save();if(v==='favoris'||v==='carnet')M.sel=null;M.pubForm=false;paint();if(v==='carte'&&M.map)setTimeout(loadView,60);if(v==='trajet')setTimeout(drawPlan,80);if(v==='favoris')fetchDyn(Object.values(B.favs).flatMap(f=>(f.pts||[]).map(p=>p.id))).then(()=>{if(B.view==='favoris')paint()});return}
  if(a==='me'){locate();return}
  if(a==='reload'){loadView();return}
  if(a==='flt'){B.f[v]=!B.f[v];save();if(v==='free')loadView();else{drawMarks();paintList()}paint();return}
  if(a==='sel'){M.pubForm=false;select(v,true);return}
  if(a==='favgo'){B.view='carte';save();paint();setTimeout(()=>select(v,true),120);return}
  if(a==='favref'){Object.values(B.favs).forEach(f=>(f.pts||[]).forEach(p=>{if(M.dyn[p.id])M.dyn[p.id].at=0}));fetchDyn(Object.values(B.favs).flatMap(f=>(f.pts||[]).map(p=>p.id))).then(paint);return}
  if(a==='sug'){const p=M.sug[+v];if(!p)return;M.sug=[];
    if(M.sugFor==='map'){if(M.map)M.map.setView([p.lat,p.lon],14)}else{B.trip[M.sugFor]={label:p.label,lat:p.lat,lon:p.lon};save();M.plan=null}
    paint();return}
  if(a==='fromme'){B.trip.from=null;save();M.plan=null;paint();return}
  if(a==='plan'){plan().then(()=>setTimeout(drawPlan,60));return}
  if(a==='tripsave'&&M.plan){B.trips.unshift({from:M.plan.from,to:M.plan.to,D:M.plan.D,n:M.plan.stops.length});B.trips=B.trips.slice(0,10);save();VB().toast('Trajet enregistré.');paint();return}
  if(a==='tripload'){const t=B.trips[+v];if(t){B.trip.from=t.from.label==='Ma position'?null:t.from;B.trip.to=t.to;save();plan().then(()=>setTimeout(drawPlan,60))}return}
  if(a==='tripdel'){B.trips.splice(+v,1);save();paint();return}
  if(a==='tripshare'&&M.plan){const P=M.plan,wp=P.stops.map(x=>x.s.lat+','+x.s.lon).join('|');
    share('Trajet Voltia',P.from.label+' → '+P.to.label+' : '+nf(P.D)+' km, '+P.stops.length+' arrêt'+(P.stops.length>1?'s':'')+' recharge.','https://www.google.com/maps/dir/?api=1&origin='+P.from.lat+','+P.from.lon+'&destination='+P.to.lat+','+P.to.lon+(wp?'&waypoints='+encodeURIComponent(wp):'')+'&travelmode=driving');return}
  if(a==='liveend'){M.liveEnd=true;paint();return}
  if(a==='liveback'){M.liveEnd=false;paint();return}
  if(a==='livecancel'){B.live=null;M.liveEnd=false;save();liveReminders();paint();VB().toast('Suivi annulé.');return}
  if(a==='livesave'&&B.live){const L=B.live,k=parseFloat(String((document.getElementById('b-lkwh')||{}).value||'').replace(',','.')),eu=parseFloat(String((document.getElementById('b-leur')||{}).value||'').replace(',','.'));
    if(!(k>0)){VB().toast('Indique l\'énergie rechargée.');return}
    B.pub.push({t:Date.now(),id:L.id,name:L.name,kwh:k,eur:eu>=0?eu:0,ann:L.price,own:L.own,home:VB().S.tariff,start:L.start});
    B.live=null;M.liveEnd=false;save();liveReminders();B.view='carnet';save();paint();VB().toast('Ticket enregistré dans le carnet.');return}
  if(a==='tk'){M.tk=M.tk===+v?null:+v;paint();return}
  if(a==='tkshare'){const x=B.pub.find(y=>String(y.t)===v);if(x)share('Ticket de recharge','Recharge '+x.name+' le '+new Date(x.t).toLocaleDateString('fr-FR')+' : '+nf(x.kwh,2)+' kWh, '+nf(x.eur,2)+' € ('+nf(x.kwh?x.eur/x.kwh:0,3)+' €/kWh)'+(x.ann!=null?', prix annoncé '+nf(x.ann,2)+' €/kWh':'')+'.','');return}
  if(a==='pubdel'){B.pub=B.pub.filter(x=>String(x.t)!==v);save();paint();return}
  if(!s)return;
  if(a==='fav'){if(B.favs[s.id])delete B.favs[s.id];else B.favs[s.id]={name:s.name,brand:s.brand,addr:s.addr,lat:s.lat,lon:s.lon,i:s.i,pts:s.pts};save();try{navigator.vibrate&&navigator.vibrate(8)}catch(x){}paintList();return}
  if(a==='star'){const n=B.notes[s.id]=B.notes[s.id]||{};n.stars=n.stars===+v?0:+v;n.t=Date.now();save();paintList();return}
  if(a==='share'){share(s.name,s.name+' · '+s.addr,'https://www.google.com/maps/search/?api=1&query='+s.lat+','+s.lon);return}
  if(a==='liveform'){M.liveForm=true;paintList();return}
  if(a==='liveformno'){M.liveForm=false;paintList();return}
  if(a==='livestart'){const g=id=>parseFloat(String((document.getElementById(id)||{}).value||'').replace(',','.'));
    const p0=g('b-lp0'),to=g('b-lto'),idle=+((document.getElementById('b-lidle')||{}).value||0);
    if(!(p0>=0&&p0<100&&to>p0&&to<=100)){VB().toast('Vérifie la batterie et l\'objectif.');return}
    const P=prixRef(s);B.live={id:s.id,name:s.name,start:Date.now(),kw:Math.min(maxKw(s)||B.obc,B.obc),price:P.v,own:P.own,pmin:P.t.min,p0,to,idle,rem:false};
    M.liveForm=false;M.sel=null;save();paint();const top=()=>{document.getElementById('view').scrollTop=0};setTimeout(top,120);liveReminders().then(()=>{paint();top()});return}
  if(a==='pubopen'){M.pubForm=true;paintList();return}
  if(a==='pubcancel'){M.pubForm=false;paintList();return}
  if(a==='pubsave'){const k=parseFloat(String((document.getElementById('b-pkwh')||{}).value||'').replace(',','.')),eu=parseFloat(String((document.getElementById('b-peur')||{}).value||'').replace(',','.'));
    if(!(k>0)){VB().toast('Indique l\'énergie rechargée.');return}
    B.pub.push({t:Date.now(),id:s.id,name:s.name,kwh:k,eur:eu>=0?eu:0,ann:prixRef(s).v,own:prixRef(s).own,home:VB().S.tariff});save();M.pubForm=false;paintList();VB().toast('Recharge ajoutée au carnet.');return}
});
document.addEventListener('input',e=>{const t=e.target;if(t.id&&t.id.startsWith('b-q-'))suggest(t.value,t.id.slice(4))});
document.addEventListener('change',e=>{
  const t=e.target,num=()=>parseFloat(String(t.value).replace(',','.'));
  if(t.id==='b-plug'){B.f.plug=t.value;save();if(B.view==='carte')loadView();else M.plan=null}
  else if(t.id==='b-pmin'){B.f.pmin=+t.value;save();if(B.view==='carte')loadView();else M.plan=null}
  else if(t.id==='b-p0'){const n=num();if(n>=0&&n<=100){B.trip.p0=n;save();M.plan=null}}
  else if(t.id==='b-p1'){const n=num();if(n>=5&&n<=60){B.trip.p1=n;save();M.plan=null}}
  else if(t.id==='b-pc'){const n=num();if(n>=30&&n<=100){B.trip.pc=n;save();M.plan=null}}
  else if(t.id==='b-pp'){const n=num();if(n>=0){B.pprice=n;save()}}
  else if(t.id==='b-obc'){B.obc=+t.value;save()}
  else if(t.id==='b-price'&&M.sel){const n=num(),o=B.notes[M.sel]=B.notes[M.sel]||{};if(n>=0)o.price=n;else delete o.price;save();paintList()}
  else if(t.id==='b-note'&&M.sel){const o=B.notes[M.sel]=B.notes[M.sel]||{};o.text=t.value.trim().slice(0,400);o.t=Date.now();save()}
});
document.addEventListener('keydown',e=>{const t=e.target;if(e.key==='Enter'&&t.id&&t.id.startsWith('b-q-')&&M.sug.length){e.preventDefault();const b=document.querySelector('#b-sug-'+t.id.slice(4)+' .bsug');if(b)b.click()}});

const css=`.blive{display:grid;gap:8px;text-decoration:none;color:var(--ink);border:2px solid var(--accent)}.blv-l{font-size:12px;font-weight:700;color:var(--accent-text)}
.blv-row{display:flex;align-items:baseline;gap:12px}.blv-row b{font-size:34px;line-height:1}.blv-row span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted)}
.blv-bar{height:10px;border-radius:99px;background:var(--line);overflow:hidden}.blv-bar i{display:block;height:100%;background:var(--accent);border-radius:99px;transition:width .6s cubic-bezier(.2,.8,.2,1)}
.blv-s{margin:0;font-size:15px}.blv-ok{color:var(--b-libre)}.blv-n{margin:0;font-size:13px;color:var(--muted)}.blvf label{justify-content:space-between}.blvf select{width:auto;min-width:140px}
:root{--b-libre:#15803d;--b-occupe:#c2410c;--b-hs:#b91c1c;--b-inconnu:#475569}
:root[data-theme="dark"]{--b-libre:#4ade80;--b-occupe:#fb923c;--b-hs:#f87171;--b-inconnu:#94a3b8}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--b-libre:#4ade80;--b-occupe:#fb923c;--b-hs:#f87171;--b-inconnu:#94a3b8}}
#b-root{display:flex;flex-direction:column;gap:12px}#b-root>.toggles{margin:0}.bslot{margin:4px -16px}.bmap{height:52vh;min-height:300px;max-height:520px;background:var(--line);z-index:0}
:root[data-theme="dark"] .bmap .leaflet-tile-pane{filter:invert(1) hue-rotate(180deg) brightness(.85) contrast(.9) saturate(.6)}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) .bmap .leaflet-tile-pane{filter:invert(1) hue-rotate(180deg) brightness(.85) contrast(.9) saturate(.6)}}
.bmap .leaflet-control-attribution{font-size:10px;background:color-mix(in srgb,var(--card) 80%,transparent);color:var(--muted)}
.bmap .leaflet-control-zoom a{width:40px;height:40px;line-height:40px;background:var(--card);color:var(--ink);border-color:var(--line)}
.bm{display:grid;place-items:center;width:34px;height:34px;border-radius:50% 50% 50% 4px;transform:rotate(-45deg);background:var(--c);border:2px solid #fff;box-shadow:0 2px 6px rgb(0 0 0 / .35);color:#fff;font:700 12px/1 inherit;font-variant-numeric:tabular-nums}
.bm>b{transform:rotate(45deg)}.bm.sel{outline:3px solid var(--accent-text);outline-offset:2px}.bm.stop{border-color:var(--crest);border-width:3px}
.brow2{display:flex;gap:8px;align-items:flex-start}.bsearch{flex:1;position:relative}.bsearch .field{width:100%;box-sizing:border-box}
.bsugs{display:grid;gap:4px;margin-top:4px}.bsugs:empty{display:none}.bsug{all:unset;cursor:pointer;padding:12px;border-radius:12px;background:var(--card);border:1px solid var(--line);font-size:15px}
.bme{all:unset;cursor:pointer;display:grid;place-items:center;width:48px;height:48px;border-radius:14px;background:var(--accent);color:var(--accent-ink);flex:none}.bme svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}
.bchips{display:flex;gap:8px;overflow-x:auto;margin:0 -16px;padding:0 16px 2px;scrollbar-width:none}.bchips::-webkit-scrollbar{display:none}
.bchip,.bsel select{flex:none;min-height:40px;padding:0 14px;border-radius:99px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:600 14px inherit;cursor:pointer;white-space:nowrap}
.bsel{flex:none}.bchip.on{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.bcount{font-weight:700;margin:0 0 8px}.blist{display:grid;gap:8px}
.brow{all:unset;box-sizing:border-box;cursor:pointer;display:flex;gap:12px;align-items:center;padding:12px 14px;border-radius:16px;background:var(--card);border:1px solid var(--line);min-height:56px}
.brow.cur{border-color:var(--accent-text)}.brow>div{flex:1;min-width:0;display:grid;gap:2px}.brow b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.brow small{font-size:13px;color:var(--muted)}
.bdot{flex:none;width:12px;height:12px;border-radius:50%;background:var(--c);box-shadow:0 0 0 3px color-mix(in srgb,var(--c) 22%,transparent)}
.bps{font-size:13px;font-weight:700;text-align:right;display:grid}.bps small{font-weight:500;color:var(--muted);font-size:12px}
.bnum{flex:none;display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:var(--accent);color:var(--accent-ink);font-weight:800}
.bdet{display:grid;gap:12px;margin:8px 0 16px}.bdet h3{margin:0;font-size:20px}.bdet h4,.bh4{margin:8px 0 0;font-size:15px}.bdet .note{margin:4px 0 0}
.bdet-h{display:flex;gap:12px;align-items:flex-start;justify-content:space-between}
.bfav,.bstar{all:unset;cursor:pointer;font-size:26px;line-height:1;color:var(--line);min-width:44px;min-height:44px;display:grid;place-items:center;transition:transform .3s cubic-bezier(.3,1.6,.5,1)}
.bfav.on,.bstar.on{color:#f59e0b}.bfav:active,.bstar:active{transform:scale(.85)}.bstars{display:flex}
.bst{display:flex;gap:8px;align-items:center;font-weight:700;margin:0}.baddr{margin:0;color:var(--muted)}
.bbads{display:flex;flex-wrap:wrap;gap:6px}.bbad{font-size:12px;font-weight:700;padding:4px 10px;border-radius:99px;background:var(--line);color:var(--ink)}.bbad.ok{background:var(--accent-soft);color:var(--accent-text)}
.bgo{display:flex;gap:8px;flex-wrap:wrap}.bgo:empty{display:none}.bgo1{flex:1;text-decoration:none;display:grid;place-items:center;min-height:48px}
.bgo2{all:unset;cursor:pointer;box-sizing:border-box;display:grid;place-items:center;min-height:48px;padding:0 16px;border-radius:14px;border:1px solid var(--line);font-weight:700;color:var(--ink);text-decoration:none}
.bpts{list-style:none;margin:0;padding:0;display:grid;gap:8px}.bpts li{display:flex;gap:12px;align-items:center}.bpts li>div{flex:1;display:grid}.bpts small{color:var(--muted);font-size:13px}
.bcalc{display:grid;gap:2px;padding:12px;border-radius:14px;background:var(--accent-soft);color:var(--ink)}.bcalc small{color:var(--muted)}
.binfo{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;margin:0;font-size:14px}.binfo dt{color:var(--muted);font-weight:600}.binfo dd{margin:0;overflow-wrap:anywhere}
.bprice{display:flex;align-items:center;gap:6px}.bprice .field{width:90px}.bnote{width:100%;box-sizing:border-box;resize:vertical;font:inherit}
.bwide{width:100%;min-height:48px;border-radius:14px;border:0;font-weight:700}
.bpub{display:grid;gap:8px}.bpub label{display:flex;align-items:center;gap:8px;font-weight:600}.bpub .field{width:100px}
.bform{display:grid;gap:8px}.bl{font-size:13px;font-weight:700;color:var(--muted);margin-top:4px}.bpick{margin:0;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.b3{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.b3 label{display:grid;gap:4px;font-size:12px;font-weight:600;color:var(--muted)}.b3 span{display:flex;align-items:center;gap:4px;color:var(--ink)}.b3 .field{width:100%;min-width:0}
.bsum{display:grid;grid-template-columns:1fr 1fr;gap:12px}.bsum>div{display:grid}.bsum b{font-size:28px}.bsum span{color:var(--muted);font-size:13px}
.blink{all:unset;cursor:pointer;color:var(--accent-text);font-weight:700;padding:8px;min-height:32px}
.bcmp{margin:8px 0 0;padding:12px;border-radius:14px;background:var(--line);font-size:14px}.bprix{display:grid;gap:2px;padding:14px;border-radius:16px;background:var(--accent-soft);color:var(--ink)}.bprix b.num{font-size:30px;line-height:1.1}.bprix span{font-size:13px;color:var(--muted)}.bprix .bprix-l{font-weight:700;color:var(--accent-text);font-size:12px;text-transform:none}.bprix .bprix-c{color:var(--ink);font-size:14px;margin-top:4px}.bprix.unk{background:var(--line)}
.btk{border-radius:16px;background:var(--card);border:1px solid var(--line);padding:4px 14px 12px;display:grid;gap:6px}.btk-h{all:unset;cursor:pointer;display:flex;gap:12px;align-items:center;min-height:52px}.btk-h>div{flex:1;display:grid;min-width:0}.btk-h small{color:var(--muted);font-size:13px}.btk-h b.num{font-size:18px}
.btk.open{border-style:dashed}.btk-b{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:0;font-size:14px;border-top:1px dashed var(--line);padding-top:8px}.btk-b dt{color:var(--muted)}.btk-b dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
.btk-v{font-size:13px;font-weight:700;color:var(--muted)}.btk-v.ok{color:var(--b-libre)}.btk-v.ko{color:var(--b-hs)}
.berr{color:var(--stop)}.bsrc{font-size:12px}`;
const st=document.createElement('style');st.textContent=css;document.head.appendChild(st);

window.VBornes={html(){return'<div id="b-root">'+inner()+'</div>'},after,homeCard(){return B.live?liveHTML(true):''}};
if(VB()&&VB().S&&(VB().S.tab==='map'||B.live))VB().render();
})();
