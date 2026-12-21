"use strict";
const NAV_KEY="navigator-muc-v1:"+(window.NAV_UID||"x");
const $=id=>document.getElementById(id);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const base=[
["ABC-01","Hauptbahnhof Süd · Le Méridien","Bayerstraße 41, München","Вокзал, гостиницы, багаж; направление зависит от маршрута. Манёвры и парковка требуют проверки.","XL / Max · аэропорт"],
["ABC-02","Kardinal-Döpfner · Wittelsbacherplatz","Kardinal-Döpfner-Straße, München","BCG и люксовые отели, северный коридор. Уточнить допустимые подъезды; BCG — ориентир района.","Premium · аэропорт"],
["ABC-03","Isartor","Isartor, Frauenstraße / Zweibrückenstraße, München","Выезды на восток и к набережной; режим остановки не проверен.","Premium · Max"],
["ABC-04","Stachus","Karlsplatz, München","Пересечение потоков центра и вокзала.","Город · отели"],
["ABC-05","Sofitel Bayerpost","Bayerstraße 12, München","Крупная гостиница у вокзала; потоки пересекаются с ABC-01.","XL / Max"],
["ABC-06","The Charles Hotel","Sophienstraße 28, München","Премиальная гостиница у Königsplatz.","Premium"],
["ABC-07","Bayerischer Hof","Promenadeplatz 2–6, München","Гостиничный и деловой поток; пересекается с ABC-02.","Premium"],
["ABC-08","Odeonsplatz","Odeonsplatz, München","Северный коридор Ludwigstraße.","Аэропорт"],
["ABC-09","Maximilianstraße · Kempinski","Maximilianstraße 17, München","Люксовый ритейл и отели.","Premium"],
["ABC-10","Arnulfpark","Arnulfpark, München","Офисы, западный коридор.","Бизнес"],
["ABC-11","Münchner Freiheit · Schwabinger Tor","Münchner Freiheit, München","Северный коридор; потенциально удобен для A9.","Аэропорт"],
["ABC-12","Arabellapark","Arabellapark, München","Бизнес-квартал и отели.","Бизнес · Premium"],
["ABC-13","Werksviertel · Ostbahnhof","München Ostbahnhof","Восточный железнодорожный узел.","Город · межгород"],
["ABC-14","Messe München","Am Messesee 2, München","Тестировать в дни выставок; проверить календарь.","Выставки"],
["ABC-15","Allianz Arena","Allianz Arena, München","Тестировать в дни матчей; доступ зависит от дорожной схемы.","События"],
["ABC-16","Olympiapark","Olympiapark, München","Тестировать после концертов и спорта.","События"],
["ABC-17","Pasing Bahnhof","München-Pasing Bahnhof","Западный железнодорожный узел.","Межгород"]
].map(([id,name,address,note,tag],i)=>({id,name,address,note,tag,core:i<3}));
const blank=()=>({version:1,synced:[],syncBad:[],logs:[],points:[],housing:[],signals:[],notes:{},eta:{}});
let data=blank(), storageOK=true;
try{const raw=localStorage.getItem(NAV_KEY);if(raw){const parsed=JSON.parse(raw);data={...blank(),...parsed}}}catch(e){storageOK=false}
const save=()=>{try{localStorage.setItem(NAV_KEY,JSON.stringify(data));return true}catch(e){storageOK=false;alert("Не удалось сохранить в браузере. Экспортируй резервную копию.");return false}};
const allPoints=()=>[...base,...data.points];
const pointName=id=>allPoints().find(p=>p.id===id)?.name||id;
const dateBerlin=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Berlin",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const timeBerlin=()=>new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Berlin",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date());
const stamp=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,9);
const format=n=>Number(n).toLocaleString("ru-RU",{maximumFractionDigits:2});
const go=(tab,scroll=true)=>{if(!$(tab))return;document.querySelectorAll("main section").forEach(s=>s.hidden=s.id!==tab);document.querySelectorAll("nav button").forEach(b=>b.setAttribute("aria-current",b.dataset.go===tab?"page":"false"));if(scroll)window.scrollTo(0,0)};
document.addEventListener("click",e=>{const b=e.target.closest("[data-go]");if(b)go(b.dataset.go);const l=e.target.closest("[data-log]");if(l){go("journal");$("logForm").elements.point.value=l.dataset.log;}});
document.querySelectorAll('input[type=date]').forEach(x=>x.value=dateBerlin());$("logForm").elements.time.value=timeBerlin();
function clock(){ $("clock").textContent=new Intl.DateTimeFormat("ru-RU",{timeZone:"Europe/Berlin",weekday:"long",day:"numeric",month:"long",hour:"2-digit",minute:"2-digit"}).format(new Date())+" · München";}clock();setInterval(clock,30000);
function filteredLogs(){const p=$("period").value,today=dateBerlin(),min=new Date(Date.now()-6*86400000).toISOString().slice(0,10);return data.logs.filter(l=>p==="all"||(p==="today"?l.date===today:l.date>=min&&l.date<=today));}
function totals(logs){return logs.reduce((a,l)=>({minutes:a.minutes+Number(l.minutes),offers:a.offers+Number(l.offers),airport:a.airport+Number(l.airport),accepted:a.accepted+Number(l.accepted),completed:a.completed+Number(l.completed)}),{minutes:0,offers:0,airport:0,accepted:0,completed:0});}
function statTable(logs){if(!logs.length)return '<p class="empty">Пока нет реальных наблюдений. Нулевые интервалы тоже важны.</p>';const groups=new Map();for(const l of logs){if(!groups.has(l.point))groups.set(l.point,[]);groups.get(l.point).push(l)}const rows=[...groups].map(([id,ls])=>[id,totals(ls),ls.length]).sort((a,b)=>a[0].localeCompare(b[0]));return '<table><thead><tr><th>Точка</th><th>Онлайн</th><th>Предл./ч</th><th>MUC/ч</th></tr></thead><tbody>'+rows.map(([id,t,n])=>'<tr><td>'+esc(id)+'<br><small>'+n+' зап.</small></td><td>'+format(t.minutes/60)+' ч</td><td>'+format(t.offers*60/t.minutes)+'</td><td>'+format(t.airport*60/t.minutes)+'</td></tr>').join("")+'</tbody></table><small>За час доступности, с учётом нулевых интервалов. Не сравнивай разные часы и дни без поправки.</small>'}
function renderStats(){const logs=filteredLogs(), all=totals(data.logs),t=totals(logs);$("pointCount").textContent=allPoints().length;$("obsCount").textContent=data.logs.length;$("rate").textContent=all.minutes?format(all.offers*60/all.minutes):"—";$("homeStats").innerHTML=statTable(data.logs)+'<div class="actions"><button data-go="journal">Добавить наблюдение</button></div>';$("journalStats").innerHTML='<div class="grid3" style="margin-top:12px"><div class="stat"><div class="num">'+format(t.minutes/60)+'</div><small>часов онлайн</small></div><div class="stat"><div class="num">'+(t.minutes?format(t.offers*60/t.minutes):"—")+'</div><small>предл./час</small></div><div class="stat"><div class="num">'+(t.minutes?format(t.airport*60/t.minutes):"—")+'</div><small>MUC/час</small></div></div>'+statTable(logs);$("journalCount").textContent="("+logs.length+")";$("journalRecords").innerHTML=logs.length?[...logs].reverse().map(l=>'<div class="point"><div class="row"><strong>'+esc(l.point)+' · '+esc(l.date)+' '+esc(l.time)+'</strong><span class="tag">'+esc(l.minutes)+' мин</span></div><p>'+esc(l.offers)+' предложений · '+esc(l.airport)+' в MUC · '+esc(l.accepted)+' принято · '+esc(l.completed)+' выполнено</p><small>'+esc(l.category)+(l.revenue!==""?" · Доход "+esc(l.revenue)+" €":"")+'</small><p>'+esc(l.note)+'</p><button class="secondary" data-remove="logs" data-id="'+esc(l.id)+'">Удалить запись</button></div>').join(""):'<div class="empty">Пусто. Добавь первое наблюдение после остановки.</div>';renderRec();}
function renderRec(){renderRank()}
function renderPoints(){const q=$("searchPoints").value.toLowerCase(),f=$("pointFilter").value;const ps=allPoints().filter(p=>(f==="all"||(f==="core"?p.core:!p.core))&&[p.id,p.name,p.address,p.note].join(" ").toLowerCase().includes(q));$("pointsList").innerHTML=ps.length?ps.map(p=>'<article class="point"><div class="row"><span class="id">'+esc(p.id)+'</span><span class="tag">'+(p.core?"Основная":"Кандидат")+'</span></div><strong>'+esc(p.name)+'</strong><p class="muted">'+esc(p.address)+'</p><p>'+esc(p.note)+'</p><span class="tag">'+esc(p.tag||"Своя точка")+'</span><details><summary>Моя заметка</summary><label>Примечание<textarea data-pnote="'+esc(p.id)+'" maxlength="400">'+esc(data.notes[p.id]||"")+'</textarea></label><button class="secondary" data-save-note="'+esc(p.id)+'">Сохранить</button></details><div class="actions">'+routeBtn(p)+'<button data-log="'+esc(p.id)+'">Записать</button></div></article>').join(""):'<p class="empty">Нет подходящих точек.</p>'}
function selects(){for(const el of document.querySelectorAll(".pointSelect")){const old=el.value;el.innerHTML=allPoints().map(p=>'<option value="'+esc(p.id)+'">'+esc(p.id+' · '+p.name)+'</option>').join("");if(allPoints().some(p=>p.id===old))el.value=old}}
function renderOther(){for(const [key,el] of [["housing","housingRecords"],["signals","signalRecords"]]){$(el).innerHTML=data[key].length?[...data[key]].reverse().map(x=>'<div class="point"><div class="row"><strong>'+esc(x.name||x.type)+'</strong><span class="tag">'+esc(x.date)+'</span></div>'+(key==="housing"?'<p>'+esc(x.point)+' · '+(x.rooms===""?"Номера неизвестны":esc(x.rooms)+" номеров/объектов")+' · '+(x.occupancy===""?"Загрузка неизвестна":esc(x.occupancy)+"%")+'</p>':'<p>'+esc(x.from)+(x.to?"–"+esc(x.to):"")+'</p>')+'<p>'+esc(x.note)+'</p><small>Источник: '+esc(x.source)+'</small><div class="actions"><button class="secondary" data-remove="'+key+'" data-id="'+esc(x.id)+'">Удалить запись</button></div></div>').join(""):'<p class="empty">Дополнительных записей пока нет.</p>'}}
function renderAll(){selects();fillPlace();renderPoints();renderStats();renderOther();}
function formObject(form){return Object.fromEntries(new FormData(form))}
function resetDates(form){form.reset();if(form.elements.date)form.elements.date.value=dateBerlin();if(form.elements.time)form.elements.time.value=timeBerlin()}
$("logForm").addEventListener("submit",e=>{e.preventDefault();const x=formObject(e.currentTarget);if(Number(x.airport)>Number(x.offers)||Number(x.accepted)>Number(x.offers)||Number(x.completed)>Number(x.accepted)){$("formStatus").textContent="Проверь: MUC и принято ≤ предложений; выполнено ≤ принято.";return}if(!Number.isInteger(Number(x.minutes))||Number(x.minutes)<=0){$("formStatus").textContent="Укажи, сколько минут был свободен онлайн (целое число).";return}data.logs.push({...x,method:"form",id:stamp()});save();sync();resetDates(e.currentTarget);$("formStatus").textContent=storageOK?"Наблюдение сохранено.":"Запись добавлена, но хранилище недоступно. Экспортируй копию.";renderStats()});
$("pointForm").addEventListener("submit",e=>{e.preventDefault();const x=formObject(e.currentTarget);const next=Math.max(17,...allPoints().map(p=>Number(p.id.split("-")[1])||0))+1;data.points.push({...x,id:"ABC-"+String(next).padStart(2,"0"),tag:"Своя точка",core:false});save();e.currentTarget.reset();renderAll()});
for(const [form,key] of [["housingForm","housing"],["signalForm","signals"]]){$(form).addEventListener("submit",e=>{e.preventDefault();const o={...formObject(e.currentTarget),id:stamp()};data[key].push(o);if(key==="signals")sendEvent(o);save();resetDates(e.currentTarget);renderOther()})}
$("goal").onchange=renderRec;$("period").onchange=renderStats;$("searchPoints").oninput=renderPoints;$("pointFilter").onchange=renderPoints;
document.addEventListener("click",e=>{const n=e.target.closest("[data-save-note]");if(n){const id=n.dataset.saveNote,el=[...document.querySelectorAll("[data-pnote]")].find(x=>x.dataset.pnote===id);data.notes[id]=el.value;save();n.textContent="Сохранено";setTimeout(()=>n.textContent="Сохранить",1300)}const d=e.target.closest("[data-remove]");if(d&&["logs","housing","signals"].includes(d.dataset.remove)&&confirm("Удалить только эту запись?")){if(d.dataset.remove==="logs"&&(data.synced||[]).includes(d.dataset.id))api({type:"nav_del",id:d.dataset.id}).then(loadStats).catch(()=>{});data[d.dataset.remove]=data[d.dataset.remove].filter(x=>x.id!==d.dataset.id);save();renderAll()}});
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
$("exportJson").onclick=()=>download("navigator-"+dateBerlin()+".json",JSON.stringify(data,null,2),"application/json");
const csvCell=x=>'"'+String(x??"").replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';
$("exportCsv").onclick=()=>{const cols=["date","time","point","minutes","offers","airport","accepted","completed","category","revenue","note"];download("navigator-log-"+dateBerlin()+".csv","\uFEFF"+[cols.join(";"),...data.logs.map(l=>cols.map(c=>csvCell(l[c])).join(";"))].join("\r\n"),"text/csv;charset=utf-8")};
function validRecord(r,keys){return r&&typeof r==="object"&&!Array.isArray(r)&&keys.every(k=>typeof r[k]==="string"&&r[k].length<=1000)}
function validateImport(v){return v&&v.version===1&&["logs","points","housing","signals"].every(k=>Array.isArray(v[k])&&v[k].length<=10000)&&v.logs.every(r=>validRecord(r,["id","date","time","point","minutes","offers","airport","accepted","completed","category","revenue","note"])&&Number(r.minutes)>0&&["offers","airport","accepted","completed"].every(k=>Number.isInteger(Number(r[k]))&&Number(r[k])>=0)&&Number(r.airport)<=Number(r.offers)&&Number(r.accepted)<=Number(r.offers)&&Number(r.completed)<=Number(r.accepted))&&v.points.every(r=>validRecord(r,["id","name","address","note"])&&/^ABC-\d+$/.test(r.id)&&!base.some(p=>p.id===r.id))&&v.housing.every(r=>validRecord(r,["id","date","point","name","rooms","occupancy","source","note"]))&&v.signals.every(r=>validRecord(r,["id","date","type","from","to","source","note"]))}
$("importFile").onchange=async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>5e6)throw Error();const v=JSON.parse(await file.text());if(!validateImport(v))throw Error();if(!confirm("Объединить копию с текущими записями? Совпадающие идентификаторы останутся как есть."))return;for(const k of ["logs","points","housing","signals"]){const ids=new Set(data[k].map(x=>x.id));for(const row of v[k])if(!ids.has(row.id)){data[k].push(row);ids.add(row.id)}}if(v.notes&&typeof v.notes==="object")for(const [k,val] of Object.entries(v.notes))if(/^ABC-\d+$/.test(k)&&typeof val==="string"&&!(k in data.notes))data.notes[k]=val.slice(0,400);save();renderAll();$("backupStatus").textContent="Копия объединена."}catch(err){$("backupStatus").textContent="Не удалось импортировать. Нужен JSON, экспортированный из Navigator."}finally{e.target.value=""}};

// ---- v0.3: общий журнал, прогноз и анализ. Сервер: тот же скрипт Google (nav_log, nav_stats, nav_event, nav_events, nav_del).
const API="https://script.google.com/macros/s/AKfycbyNZMyH5wZ6bfYBWSS2fMqQX2I8mugu4t9ZHB3BMFZBDE8nLOzMoZKzqrl_OvayQ9bH1w/exec";
const tokenNav=()=>{try{return localStorage.getItem("navigator-token")}catch(e){return null}};
const api=b=>fetch(API,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({...b,token:tokenNav()})}).then(r=>r.json());
function berlinParts(d){const f=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Berlin",weekday:"short",hour:"2-digit",hourCycle:"h23"}).formatToParts(d);return{wd:f.find(x=>x.type==="weekday").value,h:Number(f.find(x=>x.type==="hour").value)}}
const isWeekend=wd=>wd==="Sat"||wd==="Sun";
const clampF=f=>Math.min(1.6,Math.max(0.6,f)),fx=f=>f.toFixed(2).replace(".",",");
const rateOf=(t,k)=>t&&t.min?t[k]*60/t.min:null;
const hrs=m=>format(Math.round(m/6)/10)+" ч";
let S=null;try{S=JSON.parse(localStorage.getItem(NAV_KEY+":stats")||"null")}catch(e){}
let NOW={wx:null,at:0};
function localModel(){const base={},groups={"Точка":{},"Час суток":{}},total={min:0,offers:0,airport:0,n:0};
  const add=(m,k,l)=>{const t=(m[k]=m[k]||{min:0,offers:0,airport:0,n:0});t.min+=Number(l.minutes)||0;t.offers+=Number(l.offers)||0;t.airport+=Number(l.airport)||0;t.n++};
  for(const l of data.logs){const d=new Date(l.date+"T12:00:00Z"),we=[0,6].includes(d.getUTCDay()),h=Number(String(l.time).slice(0,2));if(Number.isNaN(h))continue;
    add(base,l.point+"|"+(we?1:0)+"|"+h,l);add(groups["Точка"],l.point,l);add(groups["Час суток"],String(h).padStart(2,"0")+":00",l);add({x:total},"x",l)}
  return{base,groups,total}}
const model=()=>{const L=localModel();return S&&S.base&&S.total.min>=L.total.min?S:L};
const todayInfo=()=>S&&S.today&&S.today.date===dateBerlin()?S.today:null;
function eventNow(e,point){if(/^ABC-\d+$/.test(e.place||"")&&e.place!==point)return false;if(!e.from)return true;const m=t=>Number(t.slice(0,2))*60+Number(t.slice(3)),n=m(timeBerlin()),f=m(e.from),to=e.to?m(e.to):f+180;return n>=f-60&&n<=to+120}
const hh=h=>String((h+24)%24).padStart(2,"0")+":00";
const what=m=>m==="airport"?"заказов в MUC":"предложений";
function forecast(point,metric){const M=model(),now=berlinParts(new Date()),td=todayInfo(),we=isWeekend(now.wd)||!!(td&&td.pub),u=m=>format(Math.round(m*100)/100);
  const t={min:0,offers:0,airport:0};for(const d of [-1,0,1]){const b=M.base[point+"|"+(we?1:0)+"|"+((now.h+d+24)%24)];if(b){t.min+=b.min;t.offers+=b.offers;t.airport+=b.airport}}
  let r,basis;const why=[];
  if(t.min>=60){r=rateOf(t,metric);basis=t.min;why.push("Замеры здесь: "+hrs(t.min)+" в "+(we?"выходные":"будни")+" с "+hh(now.h-1)+" до "+hh(now.h+2)+" — "+u(r)+" "+what(metric)+" в час.")}
  else{const pt=M.groups["Точка"]&&M.groups["Точка"][point];if(!pt||pt.min<60)return null;r=rateOf(pt,metric);basis=pt.min;
    why.push("В это время здесь замеров нет. В среднем на точке "+u(r)+" "+what(metric)+" в час (за "+hrs(pt.min)+").");
    const H=M.groups["Час суток"]&&M.groups["Час суток"][hh(now.h)],tr=rateOf(M.total,metric);
    if(H&&H.min>=120&&tr){const f=clampF(rateOf(H,metric)/tr);if(Math.abs(f-1)>=0.05){r*=f;why.push("Около "+now.h+" ч по всем точкам "+what(metric)+" ×"+fx(f)+" от среднего (по "+hrs(H.min)+").")}}}
  if(S&&S.groups&&S.total.min){const tr=rateOf(S.total,metric),cond=[];
    if(NOW.wx){const w=NOW.wx,k=w.snowfall>0?"снег":w.precipitation>=0.2?"дождь":"сухо";cond.push(["Погода",k,k==="сухо"?"Сейчас сухо":"Сейчас "+k])}
    if(td){const k=td.pub?"праздник":td.eve?"канун праздника":td.school?"школьные каникулы":"обычный день";cond.push(["Праздники и каникулы",k,k==="праздник"?"Сегодня праздник ("+td.pub+")":k==="канун праздника"?"Сегодня канун праздника":k==="школьные каникулы"?"Школьные каникулы ("+td.school+")":"Обычный день"]);
      const evs=(td.events||[]).filter(e=>eventNow(e,point));cond.push(["События",evs.length?"есть событие":"нет событий",evs.length?"Сейчас событие: "+evs.map(e=>e.name+(e.from?" ("+e.from+(e.to?"–"+e.to:"")+")":"")).join(", "):"Событий рядом нет"])}
    const fri=(now.wd==="Fri"||now.wd==="Sat")&&(now.h>=21||now.h<4);if(fri)cond.push(["Ночь пт/сб","ночь пт/сб 21–04","Ночь пятницы или субботы"]);
    for(const [g,k,label] of cond){const c=S.groups[g]&&S.groups[g][k];if(!c||c.min<180||!tr)continue;const f=clampF(rateOf(c,metric)/tr);if(Math.abs(f-1)>=0.05){r*=f;why.push(label+": в таких условиях "+what(metric)+" ×"+fx(f)+" от среднего (по "+hrs(c.min)+").")}}}
  if(td)for(const e of (td.events||[]))if(e.place===point&&eventNow(e,point)&&!why.some(x=>x.includes(e.name)))why.push("У этой точки сейчас: "+e.type+" — "+e.name+". Влияние появится в расчёте, когда накопится 3 ч замеров во время событий.");
  return{r,basis,why,low:basis<180}}
const routeUrl=p=>"https://www.google.com/maps/dir/?api=1&travelmode=driving&destination="+encodeURIComponent(p.address);
const routeBtn=(p,small)=>'<a class="btn"'+(small?' style="min-height:36px;padding:6px 10px"':'')+' href="'+routeUrl(p)+'" target="_blank" rel="noopener">🧭 Маршрут</a>';
function renderRank(){const metric=$("goal").value==="airport"?"airport":"offers",win=metric==="airport"?30:15,unit=metric==="airport"?"заказа в MUC":"предложения";
  const pr=f=>Math.round((1-Math.exp(-f.r*win/60))*100);
  const rows=allPoints().map(p=>({p,f:forecast(p.id,metric)})),has=rows.filter(x=>x.f).sort((a,b)=>b.f.r-a.f.r),none=rows.filter(x=>!x.f);
  if(has.length){const b=has[0];$("recKicker").textContent="Лучшая точка сейчас"+(b.f.low?" · данных мало":"");$("recTitle").textContent=b.p.id+" · "+b.p.name;
    $("recText").textContent="Шанс "+unit+" за "+win+" мин ≈ "+pr(b.f)+"% ("+format(Math.round(b.f.r*100)/100)+" в час)."+(has[1]?" Следом "+has[1].p.id+": "+pr(has[1].f)+"%.":"");
    $("recMore").textContent=b.f.why.join(" ");$("recRoute").innerHTML=routeBtn(b.p)}
  else{$("recKicker").textContent="Прогноза пока нет";$("recTitle").textContent="Нужны замеры";$("recText").textContent="Встаньте на точку, нажмите «Старт» и считайте предложения. После часа замеров в похожее время точка появится в рейтинге с шансом заказа и объяснением.";$("recMore").textContent="";$("recRoute").innerHTML=""}
  $("rankSub").textContent="По шансу "+unit+" в ближайшие "+win+" минут. Под каждой точкой — почему именно сейчас так."+(S&&S.total?" Всего замеров: "+hrs(S.total.min)+".":"");
  $("rankList").innerHTML=has.map((x,i)=>'<div class="point rank'+(i?"":" top")+'"><div class="row"><strong>'+(i+1)+'. '+esc(x.p.id)+' · '+esc(x.p.name)+'</strong><span class="tag pct">'+pr(x.f)+'%</span></div><small>'+format(Math.round(x.f.r*100)/100)+' в час · основа '+hrs(x.f.basis)+(x.f.low?" · мало данных":"")+'</small><ul class="why">'+x.f.why.map(w=>'<li>'+esc(w)+'</li>').join("")+'</ul><div class="actions">'+routeBtn(x.p)+'<button class="secondary" data-shift="'+esc(x.p.id)+'">Встал здесь — старт замера</button></div></div>').join("")+
   (none.length?'<details class="panel"><summary>Без замеров в это время: '+none.length+' точек</summary><p class="muted">Шанс не считаем, пока нет хотя бы часа замеров. В скобках — исходная гипотеза, почему точка интересна.</p>'+none.map(x=>'<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><span>'+esc(x.p.id)+' · '+esc(x.p.name)+(x.p.tag?' <small>('+esc(x.p.tag)+')</small>':'')+'</span><span style="display:flex;gap:6px">'+routeBtn(x.p,1)+'<button class="secondary" style="min-height:36px;padding:6px 10px" data-shift="'+esc(x.p.id)+'">Замерить</button></span></div>').join("")+'</details>':"")}
document.addEventListener("click",e=>{const b=e.target.closest("[data-shift]");if(!b)return;if(shift){alert("Сначала завершите текущий замер.");return}$("shiftPoint").value=b.dataset.shift;$("shiftPoint").dispatchEvent(new Event("change"));$("shift").scrollIntoView({behavior:"smooth"})});
let syncing=false,syncAgain=false;
function syncText(){const ok=new Set(data.synced||[]),bad=new Set(data.syncBad||[]),wait=data.logs.filter(l=>!ok.has(l.id)&&!bad.has(l.id)).length;
  $("syncStatus").textContent=wait?"Ждут отправки в общую таблицу: "+wait+" (уйдут, когда будет связь).":"Все замеры в общей таблице."+(bad.size?" Не прошли проверку: "+bad.size+".":"")}
async function sync(){if(!tokenNav())return syncText();if(syncing){syncAgain=true;return}const ok=new Set(data.synced||[]),bad=new Set(data.syncBad||[]);
  const todo=data.logs.filter(l=>!ok.has(l.id)&&!bad.has(l.id)).slice(0,200);if(!todo.length)return syncText();
  syncing=true;try{const r=await api({type:"nav_log",rows:todo.map(l=>({...l,pointName:pointName(l.point)}))});
    if(r&&r.ok&&Array.isArray(r.ids)){const got=new Set(r.ids);data.synced=[...ok,...r.ids];data.syncBad=[...bad,...todo.filter(l=>!got.has(l.id)).map(l=>l.id)];save();loadStats()}}
  catch(e){}finally{syncing=false;syncText();if(syncAgain){syncAgain=false;sync()}}}
async function loadStats(){if(!tokenNav())return;try{const r=await api({type:"nav_stats"});if(r&&r.ok){S=r;try{localStorage.setItem(NAV_KEY+":stats",JSON.stringify(r))}catch(e){}renderRec();renderAnalysis()}}catch(e){}}
async function weatherNow(){if(Date.now()-NOW.at<15*60000)return;try{const j=await (await fetch("https://api.open-meteo.com/v1/forecast?latitude=48.14&longitude=11.58&current=temperature_2m,precipitation,snowfall,is_day&timezone=Europe%2FBerlin")).json();if(j.current){NOW={wx:j.current,at:Date.now()};renderRec()}}catch(e){}}
let EVENTS=null;
async function loadEvents(){try{const r=await api({type:"nav_events"});if(r&&r.ok){EVENTS=r.events;renderEvents()}else if(!EVENTS)$("sharedEvents").innerHTML='<p class="empty">Общие события появятся после обновления серверного скрипта.</p>'}catch(e){if(!EVENTS)$("sharedEvents").innerHTML='<p class="empty">Нет связи с сервером.</p>'}}
function renderEvents(){$("sharedEvents").innerHTML=EVENTS.length?EVENTS.map(e=>'<div class="point"><div class="row"><strong>'+esc(e.name)+'</strong><span class="tag">'+esc(e.date.slice(8)+"."+e.date.slice(5,7))+(e.from?" "+esc(e.from)+(e.to?"–"+esc(e.to):""):"")+'</span></div><p>'+esc(e.type)+(e.place?" · "+esc(e.place):" · весь город")+'</p><small>'+(e.src?"Источник: "+esc(e.src)+" · ":"")+"внёс "+esc(e.by)+'</small></div>').join(""):'<p class="empty">Пока событий нет. Добавьте ближайший матч, концерт или выставку выше.</p>'}
function sendEvent(o){api({type:"nav_event",event:{date:o.date,from:o.from,to:o.to,type:o.type,place:o.place,name:o.note,source:o.source}}).then(r=>{$("sigStatus")&&($("sigStatus").textContent=r&&r.ok?"Событие добавлено в общий список.":"Сохранено только на этом телефоне.");loadEvents()}).catch(()=>{})}
function fillPlace(){const el=$("sigPlace");if(!el)return;const old=el.value;el.innerHTML='<option value="">Весь город</option>'+allPoints().map(p=>'<option value="'+esc(p.id)+'">'+esc(p.id+" · "+p.name)+'</option>').join("");el.value=old||""}
const ANA=["Час суток","Будни / выходные","День недели","Точка","Погода","Температура","Праздники и каникулы","События","Ночь пт/сб","Светло / темно","Сезон","Месяц"];
const WDO=["пн","вт","ср","чт","пт","сб","вс"];
function renderAnalysis(){if(!S||!S.groups){$("anaHead").innerHTML='<p class="muted">Общих данных пока нет. Как только серверный скрипт обновят, здесь появятся все замеры всех водителей.</p>';$("anaGroups").innerHTML="";return}
  const m=$("anaMetric").value,t=S.total,unit=m==="airport"?"MUC/ч":"предл./ч",a=S.accuracy;
  $("anaHead").innerHTML='<div class="grid3"><div class="stat"><div class="num">'+hrs(t.min)+'</div><small>наблюдений</small></div><div class="stat"><div class="num">'+t.n+'</div><small>записей · водителей: '+S.drivers+'</small></div><div class="stat"><div class="num accent">'+(t.min?format(Math.round(rateOf(t,m)*100)/100):"—")+'</div><small>'+unit+' в среднем</small></div></div>'+
    '<p>'+(a?"Точность прогноза: прогноз "+fx(a.fc)+", факт "+fx(a.act)+" предл./ч, средняя ошибка "+fx(a.mae)+" ("+a.n+" замеров секундомером).":"Точность прогноза появится после замеров секундомером: прогноз пишется рядом с фактом.")+'</p><small>Обновлено '+esc(new Date(S.at).toLocaleString("ru-RU",{timeZone:"Europe/Berlin",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}))+'. Бледные полосы — меньше 3 ч замеров, выводы по ним рано делать.</small>';
  $("anaGroups").innerHTML=ANA.filter(g=>S.groups[g]).map(g=>{const G=S.groups[g];let ks=Object.keys(G);ks.sort(g==="День недели"?(x,y)=>WDO.indexOf(x)-WDO.indexOf(y):(x,y)=>x.localeCompare(y,"ru"));
    const mx=Math.max(...ks.map(k=>rateOf(G[k],m)||0),0.01);
    return '<div class="panel"><h3>'+esc(g)+'</h3>'+ks.map(k=>{const r=rateOf(G[k],m)||0;return '<div class="abar'+(G[k].min<180?" low":"")+'"><div class="lbl"><span>'+esc(k)+'</span><span>'+format(Math.round(r*100)/100)+' · '+hrs(G[k].min)+'</span></div><div class="trk"><div class="fil" style="width:'+(r/mx*100)+'%"></div></div></div>'}).join("")+'</div>'}).join("")}
$("anaMetric").onchange=renderAnalysis;$("anaReload").onclick=()=>{$("anaReload").textContent="Обновляю…";loadStats().finally(()=>{$("anaReload").textContent="Обновить"})};
$("shiftPoint").addEventListener("change",()=>{const f=forecast($("shiftPoint").value,"offers");$("shiftStatus").textContent=f?"Прогноз здесь сейчас: "+format(Math.round(f.r*100)/100)+" предл./ч, шанс предложения за 15 мин ≈ "+Math.round((1-Math.exp(-f.r/4))*100)+"%.":"Для этой точки прогноза ещё нет — нужен час замеров."});
window.addEventListener("online",sync);setInterval(sync,120000);setInterval(loadStats,600000);setInterval(weatherNow,900000);
// ---- v0.2: замер на точке секундомером. Идущий замер хранится отдельно и переживает закрытие приложения.
const SHIFT_KEY=NAV_KEY+":shift";
let shift=null;try{shift=JSON.parse(localStorage.getItem(SHIFT_KEY)||"null")}catch(e){}
const saveShift=()=>{try{shift?localStorage.setItem(SHIFT_KEY,JSON.stringify(shift)):localStorage.removeItem(SHIFT_KEY)}catch(e){}};
const mmss=ms=>{const m=Math.floor(ms/60000),h=Math.floor(m/60);return h?h+":"+String(m%60).padStart(2,"0")+" ч":m+":"+String(Math.floor(ms/1000)%60).padStart(2,"0")};
function renderShift(){const on=!!shift;$("shiftIdle").hidden=on;$("shiftRun").hidden=!on;if(!on)return;
  $("shiftWhere").textContent=shift.point+" · "+pointName(shift.point);$("nOffer").textContent=shift.offers;$("nMuc").textContent=shift.airport;$("shiftTime").textContent=mmss(Date.now()-shift.t0);$("cUndo").disabled=!shift.hist.length}
setInterval(()=>{if(shift)$("shiftTime").textContent=mmss(Date.now()-shift.t0)},1000);
$("shiftStart").onclick=()=>{const f=forecast($("shiftPoint").value,"offers");shift={fc:f?Math.round(f.r*100)/100:"",point:$("shiftPoint").value,t0:Date.now(),date:dateBerlin(),time:timeBerlin(),offers:0,airport:0,hist:[]};saveShift();$("shiftStatus").textContent="";renderShift()};
$("cOffer").onclick=()=>{shift.offers++;shift.hist.push("o");saveShift();renderShift()};
$("cMuc").onclick=()=>{shift.offers++;shift.airport++;shift.hist.push("m");saveShift();renderShift()};
$("cUndo").onclick=()=>{const x=shift.hist.pop();if(x==="o")shift.offers--;if(x==="m"){shift.offers--;shift.airport--}saveShift();renderShift()};
let lastShiftId=null;
function endShift(took){
  let min=Math.max(1,Math.round((Date.now()-shift.t0)/60000));
  if(min>240){const v=prompt("Замер идёт "+format(min/60)+" ч — возможно, забыли остановить. Сколько минут вы реально были свободны онлайн?",String(min));if(v===null)return;const n=Math.round(Number(v));if(!(n>0&&n<=1440))return alert("Нужно число минут от 1 до 1440.");min=n}
  const offers=Math.max(shift.offers,took?1:0);
  const row={date:shift.date,time:shift.time,point:shift.point,minutes:String(min),offers:String(offers),airport:String(shift.airport),accepted:took?"1":"0",completed:took?"1":"0",category:"Все",revenue:"",note:"",method:"timer",forecast:shift.fc??"",id:stamp()};
  data.logs.push(row);save();sync();lastShiftId=row.id;shift=null;saveShift();renderShift();renderStats();
  $("shiftStatus").innerHTML="Записано: "+esc(row.point)+", "+min+" мин, "+offers+" предл., "+row.airport+" в MUC"+(took?", заказ взят":"")+". <a href=\"#\" id=\"shiftUndo\">Отменить запись</a>";
  $("shiftUndo").onclick=e=>{e.preventDefault();data.logs=data.logs.filter(l=>l.id!==lastShiftId);save();renderStats();$("shiftStatus").textContent="Запись удалена."};
}
$("shiftTook").onclick=()=>endShift(true);$("shiftLeft").onclick=()=>endShift(false);
renderAll();renderShift();renderAnalysis();sync();loadStats();loadEvents();weatherNow();
