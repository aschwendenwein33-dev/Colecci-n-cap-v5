// Enlace con 1891 BD (Comisión de Historia y Patrimonio Histórico de Peñarol), por su conector público.
(function(raiz){
'use strict';
var URL_MCP='https://mcp.1891.uy/mcp',DIAS=30,cola=Promise.resolve();
function limpio(s){return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z\s]/g,' ').replace(/\s+/g,' ').trim();}
function sinApodo(s){return String(s||'').replace(/["“”«»'‘’][^"“”«»'‘’]*["“”«»'‘’]/g,' ').replace(/\([^)]*\)/g,' ').replace(/\s+/g,' ').trim();}
function dist(a,b){ // letras de diferencia, contando un cambio de orden como uno
  if(Math.abs(a.length-b.length)>1) return 9;
  var d=[],i,j;for(i=0;i<=a.length;i++){d[i]=[i];for(j=1;j<=b.length;j++) d[i][j]=i?0:j;}
  for(i=1;i<=a.length;i++) for(j=1;j<=b.length;j++){
    d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1));
    if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1]) d[i][j]=Math.min(d[i][j],d[i-2][j-2]+1);
  }
  return d[a.length][b.length];
}
function guardado(k){try{var v=JSON.parse(localStorage.getItem('1891:'+k));return v&&Date.now()-v.t<DIAS*864e5?v.d:undefined;}catch(e){}}
function guardar(k,d){try{localStorage.setItem('1891:'+k,JSON.stringify({t:Date.now(),d:d}));}catch(e){}}
async function pedir(nombre,args,intento){
  var r=await fetch(URL_MCP,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},referrerPolicy:'no-referrer',
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:nombre,arguments:args}})});
  if(r.status===429&&!intento){ await new Promise(function(f){setTimeout(f,Math.min(20,+r.headers.get('Retry-After')||5)*1000);}); return pedir(nombre,args,1); }
  if(!r.ok) throw new Error('1891 '+r.status);
  var t=await r.text(),l=t.split('\n').filter(function(x){return x.indexOf('data:')===0;}).pop(),j=JSON.parse(l?l.slice(5):t);
  if(j.error||!j.result||j.result.isError) throw new Error('1891');
  return JSON.parse(j.result.content[0].text).data;
}
function consultar(nombre,args){ // de a una, para no abusar del servicio
  var p=cola.then(function(){return pedir(nombre,args);});cola=p.catch(function(){});return p;
}
function rango(anio){var y=String(anio||'').match(/\d{4}/g);return y?{desde:+y[0],hasta:+(y[1]||y[0])}:null;}
async function buscarJugador(nombre,anio){
  var n=sinApodo(nombre),pal=limpio(n).split(' ').filter(function(p){return p.length>2&&!/^(del?|los|las|san)$/.test(p);}),r=rango(anio);
  if(!pal.length||!r) return null;
  var sueltas=n.split(' ').filter(function(p){return limpio(p).length>3;}).reverse();
  var consultas=[n].concat(sueltas).concat(sueltas.filter(function(p){return p.length>5;}).map(function(p){return p.slice(0,3);})),vistos={};
  for(var i=0;i<consultas.length;i++){
    var res=(await consultar('find_player',{search:consultas[i],limit:50})).results||[];
    var cand=res.filter(function(x){return !vistos[x.id_jugador];}).map(function(x){
      vistos[x.id_jugador]=1;
      var t=limpio(x.nombre+' '+(x.apodo||'')).split(' '),exactas=0,parecidas=0;
      pal.forEach(function(p){ if(t.indexOf(p)>=0) exactas++; else if(p.length>4&&t.some(function(q){return dist(p,q)<=1;})) parecidas++; });
      return {id:x.id_jugador,nombre:x.nombre,puntos:exactas+parecidas*.8,debut:x.fecha_debut?+x.fecha_debut.slice(0,4):null};
    }).filter(function(x){return x.puntos>=(pal.length>1?1.6:.8)&&(!x.debut||x.debut<=r.hasta+1);}).sort(function(a,b){return b.puntos-a.puntos;}).slice(0,8);
    var bien=[];
    for(var k=0;k<cand.length;k++){
      if(bien.length&&cand[k].puntos<bien[0].puntos) break;
      // se confirma que haya jugado en ese año (o el anterior o siguiente, por las temporadas partidas)
      var d=await consultar('get_player_matches',{id:cand[k].id,dateFrom:(r.desde-1)+'-07-01',dateTo:(r.hasta+1)+'-12-31',limit:1});
      if((d.results||[]).length) bien.push(cand[k]);
    }
    if(bien.length===1) return bien[0];
    if(bien.length>1) return null; // hay más de uno posible: mejor no adivinar
  }
  return null;
}
// [{nombre,anio}] -> [{nombre,anios:['2003','2012-13']}], de más a menos veces ganado
function titulos(l){
  var m={},o=[];(l||[]).forEach(function(t){
    var n=String(t.nombre||'').replace(/\s+/g,' ').trim(),a=String(t.anio||'').replace(/^(\d{4})\d{2}(\d{2})$/,'$1-$2');if(!n) return;
    if(!m[n]){m[n]={nombre:n,anios:[]};o.push(m[n]);} if(a&&m[n].anios.indexOf(a)<0) m[n].anios.push(a);
  });
  o.forEach(function(t){t.anios.sort();});return o.sort(function(x,y){return y.anios.length-x.anios.length;});
}
async function jugador(nombre,anio){
  if(!String(nombre||'').trim()) return null;
  var k='j3:'+limpio(sinApodo(nombre))+':'+anio,g=guardado(k);if(g!==undefined) return g;
  var c=await buscarJugador(nombre,anio),d=null;
  if(c){
    var ficha=(await consultar('get_player',{id:c.id})).player,p=ficha.perfil,num=function(x){return +x||0;};
    d={id:c.id,nombre:p.nombre,completo:(p.nombre_completo||'').trim(),apodo:p.apodo||'',posicion:p.posicion||'',pais:p.pais||'',debut:(p.fecha_debut||'').slice(0,10),
      nacimiento:(p.fecha_nacimiento||'').slice(0,10),lugar:p.departamento||'',
      ganados:num(p.ofganados),empatados:num(p.ofempatados),perdidos:num(p.ofperdidos),partidos:num(p.ofganados)+num(p.ofempatados)+num(p.ofperdidos)+num(p.ofanulados),goles:num(p.ofgoles),
      clasicos:num(p.clofganados)+num(p.clofempatados)+num(p.clofperdidos)+num(p.clofanulados),clasicosGanados:num(p.clofganados),clasicosGoles:num(p.clofgoles),
      amistosos:num(p.amganados)+num(p.amempatados)+num(p.amperdidos),amistososGoles:num(p.amgoles),titulos:titulos(ficha.oficiales)};
  }
  guardar(k,d);return d;
}
async function partido(fecha){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(fecha||'')) return null;
  var k='p2:'+fecha,g=guardado(k);if(g!==undefined) return g;
  var r=(await consultar('find_matches',{dateFrom:fecha,dateTo:fecha,limit:2})).results||[],m=r.length===1?r[0]:null;
  var d=m?{id:m.id_p,rival:m.rival,gp:m.goles_p,gr:m.goles_r,torneo:(m.nombre_camp||'').trim(),estadio:m.estadio||'',goles:(m.text||'').trim(),pp:m.goles_penales_p,pr:m.goles_penales_r}:null;
  guardar(k,d);return d;
}
function el(tag,attrs){
  var n=document.createElement(tag);Object.keys(attrs||{}).forEach(function(k){n.setAttribute(k,attrs[k]);});
  for(var i=2;i<arguments.length;i++) if(arguments[i]!=null&&arguments[i]!=='') n.append(arguments[i]);return n;
}
var CSS='.historia{margin-top:48px;border-top:1px solid #3a372f;padding-top:28px;color:#EDE8DF;font-family:Archivo,sans-serif;max-width:680px}'
+'.historia h2{font:900 24px/1.15 Poppins,sans-serif;margin:0 0 18px;color:#EDE8DF}.historia h3{font:900 27px/1.1 Poppins,sans-serif;margin:0;color:#FFCB05;overflow-wrap:anywhere}'
+'.historia h4{font:700 16px/1.3 Archivo,sans-serif;margin:22px 0 8px;color:#EDE8DF}.historia p{margin:6px 0 0;font-size:16px;line-height:1.5;color:#cfcabf}'
+'.historia .partido{margin-bottom:30px}.historia .partido strong{font-size:20px;color:#EDE8DF}'
+'.historia .cifras{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1px;margin:18px 0 0;background:#3a372f;border:1px solid #3a372f}.historia .cifras div{background:#141311;padding:14px 12px}'
+'.historia .cifras dt{font-size:14px;line-height:1.3;color:#b3aea3}.historia .cifras dd{margin:0;font:900 30px/1.1 Poppins,sans-serif;color:#EDE8DF}.historia .cifras div{display:flex;flex-direction:column-reverse;justify-content:flex-end;gap:4px}'
+'.historia ul{list-style:none;margin:0;padding:0}.historia li{padding:9px 0;border-top:1px solid #2b2924;font-size:16px;line-height:1.4;color:#EDE8DF}.historia li span{display:block;color:#b3aea3;font-size:15px}'
+'.historia .fuente{font-size:14px;color:#a39f94;margin-top:20px}.historia button{min-height:44px;padding:0 18px;margin-top:12px;border:1px solid #FFCB05;border-radius:6px;background:none;color:#FFCB05;font:700 15px Archivo,sans-serif;cursor:pointer}';
function estilos(){ if(document.getElementById('css1891')) return;var e=el('style',{id:'css1891'},CSS);document.head.prepend(e); }
function fecha(f){return f.split('-').reverse().join('/');}
function cuantos(n,uno,varios){return n+' '+(n===1?uno:varios);}
function verPartido(j,m){
  var res='Peñarol '+m.gp+' – '+m.gr+' '+m.rival+(m.pp!=null&&m.pr!=null?' ('+m.pp+'–'+m.pr+' en penales)':'');
  return el('div',{class:'partido'},el('strong',{},res),el('p',{},[fecha(j.fechaPartido),m.torneo,m.estadio].filter(Boolean).join(', ')),m.goles?el('p',{},'Goles: '+m.goles):null);
}
function verJugador(p){
  var caja=el('div',{class:'jugador'},el('h3',{},p.nombre+(p.apodo?' «'+p.apodo+'»':''))),cifras=el('dl',{class:'cifras'});
  if(p.completo&&limpio(p.completo)!==limpio(p.nombre)) caja.append(el('p',{},p.completo));
  var linea=[p.posicion,p.pais==='Uruguay'&&p.lugar&&p.lugar!=='Uruguay'?p.lugar+', Uruguay':p.pais].filter(Boolean).join(', ');if(linea) caja.append(el('p',{},linea));
  var fechas=[p.nacimiento?'Nació el '+fecha(p.nacimiento):'',p.debut?(p.nacimiento?'debutó en Peñarol el ':'Debutó en Peñarol el ')+fecha(p.debut):''].filter(Boolean).join(' y ');if(fechas) caja.append(el('p',{},fechas+'.'));
  if(p.partidos){
    [['Partidos oficiales',p.partidos],['Goles',p.goles],['Ganados',p.ganados],['Empatados',p.empatados],['Perdidos',p.perdidos],['Clásicos',p.clasicos]].forEach(function(c){cifras.append(el('div',{},el('dt',{},c[0]),el('dd',{},String(c[1]))));});
    caja.append(cifras);
  } else caja.append(el('p',{},'Sin partidos oficiales registrados.'));
  if(p.clasicos) caja.append(el('p',{},'En clásicos oficiales: '+cuantos(p.clasicosGanados,'ganado','ganados')+' y '+cuantos(p.clasicosGoles,'gol','goles')+'.'));
  if(p.amistosos) caja.append(el('p',{},'Además jugó '+cuantos(p.amistosos,'amistoso','amistosos')+' e hizo '+cuantos(p.amistososGoles,'gol','goles')+'.'));
  if(p.titulos.length){
    var ul=el('ul');p.titulos.forEach(function(t){ul.append(el('li',{},t.nombre,t.anios.length?el('span',{},t.anios.join(', ')):null));});
    caja.append(el('h4',{},'Títulos oficiales'),ul);
  }
  return caja;
}
// Devuelve una sección que se completa sola, sin salir de la página.
// Por defecto, si 1891 no responde o no hay certeza, queda oculta. Con avisar=true lo explica.
function seccion(j,avisar){
  estilos();
  var s=el('section',{class:'historia','aria-live':'polite'}),hay=!!(String(j.jugador||'').trim()||j.fechaPartido);s.hidden=!avisar||!hay;
  function buscar(){
    var fallo=false,mal=function(){fallo=true;return null;};
    s.replaceChildren(el('h2',{},'En la historia de Peñarol'),el('p',{},'Buscando los datos…'));
    Promise.all([jugador(j.jugador,j.anio).catch(mal),partido(j.fechaPartido).catch(mal)]).then(function(r){
      var p=r[0],m=r[1];s.replaceChildren(el('h2',{},'En la historia de Peñarol'));
      if(m) s.append(verPartido(j,m));
      if(p) s.append(verJugador(p));
      if(p||m) s.append(el('p',{class:'fuente'},'Fuente: 1891 BD, Comisión de Historia y Patrimonio Histórico del Club Atlético Peñarol.'));
      if(fallo){ var b=el('button',{type:'button'},'Probar de nuevo');b.onclick=buscar;s.append(el('p',{},'No se pudieron traer todos los datos.'),b); }
      else if(!p&&String(j.jugador||'').trim()) s.append(el('p',{},'No encontramos con certeza a este jugador en 1891 BD. Revisá que el nombre y el año de la camiseta estén bien escritos.'));
      else if(!p&&!m) s.append(el('p',{},'No encontramos ese partido en 1891 BD. Revisá la fecha.'));
      s.hidden=!hay||!(p||m||avisar);
      if(!avisar&&(p||m)) [].slice.call(s.children).forEach(function(n){ if(n.tagName==='BUTTON'||(n.tagName==='P'&&!n.className)) n.remove(); });
    });
  }
  if(hay) buscar();
  return s;
}
raiz.Historia1891={jugador:jugador,partido:partido,seccion:seccion};
})(typeof window!=='undefined'?window:globalThis);
