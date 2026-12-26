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
async function jugador(nombre,anio){
  if(!String(nombre||'').trim()) return null;
  var k='j2:'+limpio(sinApodo(nombre))+':'+anio,g=guardado(k);if(g!==undefined) return g;
  var c=await buscarJugador(nombre,anio),d=null;
  if(c){
    var p=(await consultar('get_player',{id:c.id})).player.perfil,num=function(x){return +x||0;};
    d={id:c.id,nombre:p.nombre,completo:(p.nombre_completo||'').trim(),apodo:p.apodo||'',posicion:p.posicion||'',pais:p.pais||'',debut:(p.fecha_debut||'').slice(0,10),
      partidos:num(p.ofganados)+num(p.ofempatados)+num(p.ofperdidos)+num(p.ofanulados),goles:num(p.ofgoles),uruguayos:num(p.campeonatosuruguayos),internacionales:num(p.campeonatosinternacionales)};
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
// Devuelve una sección que se completa sola; si 1891 no responde o no hay certeza, queda oculta.
function seccion(j){
  var s=el('section',{class:'historia'});s.hidden=true;
  Promise.all([jugador(j.jugador,j.anio).catch(function(){return null;}),partido(j.fechaPartido).catch(function(){return null;})]).then(function(r){
    var p=r[0],m=r[1];if(!p&&!m) return;
    s.append(el('h2',{},'En la historia de Peñarol'));
    if(m){
      var res='Peñarol '+m.gp+' – '+m.gr+' '+m.rival+(m.pp!=null&&m.pr!=null?' ('+m.pp+'–'+m.pr+' en penales)':'');
      s.append(el('div',{class:'dato'},el('strong',{},res),el('p',{},[j.fechaPartido.split('-').reverse().join('/'),m.torneo,m.estadio].filter(Boolean).join(', ')),m.goles?el('p',{},'Goles: '+m.goles):null,
        el('a',{href:'https://1891.uy/partidos/'+m.id+'/ver',target:'_blank',rel:'noopener noreferrer'},'Ver el partido en 1891 BD')));
    }
    if(p){
      var tit=[p.uruguayos?p.uruguayos+(p.uruguayos===1?' Campeonato Uruguayo':' Campeonatos Uruguayos'):'',p.internacionales?p.internacionales+(p.internacionales===1?' título internacional':' títulos internacionales'):''].filter(Boolean).join(' y ');
      s.append(el('div',{class:'dato'},el('strong',{},p.nombre+(p.apodo?' («'+p.apodo+'»)':'')),el('p',{},[p.posicion,p.pais,p.debut?'debutó el '+p.debut.split('-').reverse().join('/'):''].filter(Boolean).join(', ')),
        el('p',{},!p.partidos?'Sin partidos oficiales registrados.':p.partidos+(p.partidos===1?' partido oficial y ':' partidos oficiales y ')+p.goles+(p.goles===1?' gol':' goles')+(tit?'. '+tit:'')),
        el('a',{href:'https://1891.uy/jugadores/'+p.id+'/ver',target:'_blank',rel:'noopener noreferrer'},'Ver su ficha en 1891 BD')));
    }
    s.append(el('p',{class:'fuente'},'Fuente: 1891 BD, Comisión de Historia y Patrimonio Histórico del Club Atlético Peñarol.'));
    s.hidden=false;
  });
  return s;
}
raiz.Historia1891={jugador:jugador,partido:partido,seccion:seccion};
})(typeof window!=='undefined'?window:globalThis);
