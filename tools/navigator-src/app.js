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
const blank=()=>({version:1,logs:[],points:[],housing:[],signals:[],notes:{},eta:{}});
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
function renderRec(){const best=bestFromData();if(best){$("recTitle").textContent=best.title;$("recText").textContent=best.text;return}const rad=Number($("radius").value),goal=$("goal").value,e=data.eta;let title=goal==="premium"?"ABC-02 · Kardinal-Döpfner":"ABC-01 · Le Méridien";let reason=goal==="premium"?"Гипотеза: люксовые гостиницы и деловые клиенты. Отдельных данных Premium пока нет.":"В проверенной выборке вокруг вокзала больше номеров. Вероятность заказа ещё не измерена.";const valid=e.date===dateBerlin()&&e.time&&e.a!==""&&e.b!=="";if(valid){const a=Number(e.a)<=rad,b=Number(e.b)<=rad;if(!a&&!b){title="Ни одна не укладывается";reason="По сохранённому времени обе точки за пределами выбранного радиуса.";}else if(a!==b){title=a?"ABC-01 · Le Méridien":"ABC-02 · Kardinal-Döpfner";reason="Только эта точка в заданном интервале по ручному замеру "+e.time+". Проверь, что позиция не изменилась."}}$("recTitle").textContent=title;$("recText").textContent=reason;}
function renderPoints(){const q=$("searchPoints").value.toLowerCase(),f=$("pointFilter").value;const ps=allPoints().filter(p=>(f==="all"||(f==="core"?p.core:!p.core))&&[p.id,p.name,p.address,p.note].join(" ").toLowerCase().includes(q));$("pointsList").innerHTML=ps.length?ps.map(p=>'<article class="point"><div class="row"><span class="id">'+esc(p.id)+'</span><span class="tag">'+(p.core?"Основная":"Кандидат")+'</span></div><strong>'+esc(p.name)+'</strong><p class="muted">'+esc(p.address)+'</p><p>'+esc(p.note)+'</p><span class="tag">'+esc(p.tag||"Своя точка")+'</span><details><summary>Моя заметка</summary><label>Примечание<textarea data-pnote="'+esc(p.id)+'" maxlength="400">'+esc(data.notes[p.id]||"")+'</textarea></label><button class="secondary" data-save-note="'+esc(p.id)+'">Сохранить</button></details><div class="actions"><a class="btn secondary" href="https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(p.address)+'" target="_blank" rel="noopener">На карте</a><button data-log="'+esc(p.id)+'">Записать</button></div></article>').join(""):'<p class="empty">Нет подходящих точек.</p>'}
function selects(){for(const el of document.querySelectorAll(".pointSelect")){const old=el.value;el.innerHTML=allPoints().map(p=>'<option value="'+esc(p.id)+'">'+esc(p.id+' · '+p.name)+'</option>').join("");if(allPoints().some(p=>p.id===old))el.value=old}}
function renderOther(){for(const [key,el] of [["housing","housingRecords"],["signals","signalRecords"]]){$(el).innerHTML=data[key].length?[...data[key]].reverse().map(x=>'<div class="point"><div class="row"><strong>'+esc(x.name||x.type)+'</strong><span class="tag">'+esc(x.date)+'</span></div>'+(key==="housing"?'<p>'+esc(x.point)+' · '+(x.rooms===""?"Номера неизвестны":esc(x.rooms)+" номеров/объектов")+' · '+(x.occupancy===""?"Загрузка неизвестна":esc(x.occupancy)+"%")+'</p>':'<p>'+esc(x.from)+(x.to?"–"+esc(x.to):"")+'</p>')+'<p>'+esc(x.note)+'</p><small>Источник: '+esc(x.source)+'</small><div class="actions"><button class="secondary" data-remove="'+key+'" data-id="'+esc(x.id)+'">Удалить запись</button></div></div>').join(""):'<p class="empty">Дополнительных записей пока нет.</p>'}}
function renderAll(){selects();renderPoints();renderStats();renderOther();$("eta1").value=data.eta.a??"";$("eta2").value=data.eta.b??"";$("etaResult").textContent=data.eta.date?"Ручной замер: "+data.eta.date+" "+data.eta.time+". После перемещения значения нужно обновить.":"Замер ещё не внесён."}
function formObject(form){return Object.fromEntries(new FormData(form))}
function resetDates(form){form.reset();if(form.elements.date)form.elements.date.value=dateBerlin();if(form.elements.time)form.elements.time.value=timeBerlin()}
$("logForm").addEventListener("submit",e=>{e.preventDefault();const x=formObject(e.currentTarget);if(Number(x.airport)>Number(x.offers)||Number(x.accepted)>Number(x.offers)||Number(x.completed)>Number(x.accepted)){$("formStatus").textContent="Проверь: MUC и принято ≤ предложений; выполнено ≤ принято.";return}if(!Number.isInteger(Number(x.minutes))||Number(x.minutes)<=0){$("formStatus").textContent="Укажи, сколько минут был свободен онлайн (целое число).";return}data.logs.push({...x,id:stamp()});save();resetDates(e.currentTarget);$("formStatus").textContent=storageOK?"Наблюдение сохранено.":"Запись добавлена, но хранилище недоступно. Экспортируй копию.";renderStats()});
$("pointForm").addEventListener("submit",e=>{e.preventDefault();const x=formObject(e.currentTarget);const next=Math.max(17,...allPoints().map(p=>Number(p.id.split("-")[1])||0))+1;data.points.push({...x,id:"ABC-"+String(next).padStart(2,"0"),tag:"Своя точка",core:false});save();e.currentTarget.reset();renderAll()});
for(const [form,key] of [["housingForm","housing"],["signalForm","signals"]]){$(form).addEventListener("submit",e=>{e.preventDefault();data[key].push({...formObject(e.currentTarget),id:stamp()});save();resetDates(e.currentTarget);renderOther()})}
$("saveEta").onclick=()=>{if(!$("eta1").checkValidity()||!$("eta2").checkValidity()){alert("Укажи время от 0 до 90 минут.");return}data.eta={a:$("eta1").value,b:$("eta2").value,date:dateBerlin(),time:timeBerlin()};save();renderAll()};
$("compareNow").onclick=()=>go("housing");$("radius").onchange=renderRec;$("goal").onchange=renderRec;$("period").onchange=renderStats;$("searchPoints").oninput=renderPoints;$("pointFilter").onchange=renderPoints;
document.addEventListener("click",e=>{const n=e.target.closest("[data-save-note]");if(n){const id=n.dataset.saveNote,el=[...document.querySelectorAll("[data-pnote]")].find(x=>x.dataset.pnote===id);data.notes[id]=el.value;save();n.textContent="Сохранено";setTimeout(()=>n.textContent="Сохранить",1300)}const d=e.target.closest("[data-remove]");if(d&&["logs","housing","signals"].includes(d.dataset.remove)&&confirm("Удалить только эту запись?")){data[d.dataset.remove]=data[d.dataset.remove].filter(x=>x.id!==d.dataset.id);save();renderAll()}});
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
$("exportJson").onclick=()=>download("navigator-"+dateBerlin()+".json",JSON.stringify(data,null,2),"application/json");
const csvCell=x=>'"'+String(x??"").replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';
$("exportCsv").onclick=()=>{const cols=["date","time","point","minutes","offers","airport","accepted","completed","category","revenue","note"];download("navigator-log-"+dateBerlin()+".csv","\uFEFF"+[cols.join(";"),...data.logs.map(l=>cols.map(c=>csvCell(l[c])).join(";"))].join("\r\n"),"text/csv;charset=utf-8")};
function validRecord(r,keys){return r&&typeof r==="object"&&!Array.isArray(r)&&keys.every(k=>typeof r[k]==="string"&&r[k].length<=1000)}
function validateImport(v){return v&&v.version===1&&["logs","points","housing","signals"].every(k=>Array.isArray(v[k])&&v[k].length<=10000)&&v.logs.every(r=>validRecord(r,["id","date","time","point","minutes","offers","airport","accepted","completed","category","revenue","note"])&&Number(r.minutes)>0&&["offers","airport","accepted","completed"].every(k=>Number.isInteger(Number(r[k]))&&Number(r[k])>=0)&&Number(r.airport)<=Number(r.offers)&&Number(r.accepted)<=Number(r.offers)&&Number(r.completed)<=Number(r.accepted))&&v.points.every(r=>validRecord(r,["id","name","address","note"])&&/^ABC-\d+$/.test(r.id)&&!base.some(p=>p.id===r.id))&&v.housing.every(r=>validRecord(r,["id","date","point","name","rooms","occupancy","source","note"]))&&v.signals.every(r=>validRecord(r,["id","date","type","from","to","source","note"]))}
$("importFile").onchange=async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>5e6)throw Error();const v=JSON.parse(await file.text());if(!validateImport(v))throw Error();if(!confirm("Объединить копию с текущими записями? Совпадающие идентификаторы останутся как есть."))return;for(const k of ["logs","points","housing","signals"]){const ids=new Set(data[k].map(x=>x.id));for(const row of v[k])if(!ids.has(row.id)){data[k].push(row);ids.add(row.id)}}if(v.notes&&typeof v.notes==="object")for(const [k,val] of Object.entries(v.notes))if(/^ABC-\d+$/.test(k)&&typeof val==="string"&&!(k in data.notes))data.notes[k]=val.slice(0,400);save();renderAll();$("backupStatus").textContent="Копия объединена."}catch(err){$("backupStatus").textContent="Не удалось импортировать. Нужен JSON, экспортированный из Navigator."}finally{e.target.value=""}};

// ---- v0.2: рекомендация по своим замерам (тот же день недели — будни/выходные, ±1 час от текущего)
const HOUR_MIN=60; // минимум минут наблюдений на точке, чтобы её сравнивать
function berlinParts(d){const f=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Berlin",weekday:"short",hour:"2-digit",hourCycle:"h23"}).formatToParts(d);return{wd:f.find(x=>x.type==="weekday").value,h:Number(f.find(x=>x.type==="hour").value)}}
const isWeekend=wd=>wd==="Sat"||wd==="Sun";
function logParts(l){const d=new Date(l.date+"T12:00:00Z");return{we:[0,6].includes(d.getUTCDay()),h:Number(String(l.time).slice(0,2))}}
function bestFromData(){
  const now=berlinParts(new Date()),we=isWeekend(now.wd),goal=$("goal").value,by=new Map();
  for(const l of data.logs){const p=logParts(l);if(p.we!==we||Number.isNaN(p.h))continue;const dh=Math.min(Math.abs(p.h-now.h),24-Math.abs(p.h-now.h));if(dh>1)continue;
    const t=by.get(l.point)||{min:0,offers:0,airport:0,n:0};t.min+=Number(l.minutes)||0;t.offers+=Number(l.offers)||0;t.airport+=Number(l.airport)||0;t.n++;by.set(l.point,t)}
  const key=goal==="airport"?"airport":"offers",unit=goal==="airport"?"MUC/ч":"предл./ч";
  const rows=[...by].filter(([,t])=>t.min>=HOUR_MIN).map(([id,t])=>({id,t,r:t[key]*60/t.min})).sort((a,b)=>b.r-a.r);
  const span=(we?"выходные":"будни")+", "+String((now.h+23)%24).padStart(2,"0")+"–"+String((now.h+2)%24).padStart(2,"0")+" ч";
  if(!rows.length)return null;
  const b=rows[0],h=format(b.t.min/60);
  let text="По вашим замерам ("+span+"): "+format(b.r)+" "+unit+" за "+h+" ч наблюдений.";
  if(rows[1])text+=" Следом "+rows[1].id+": "+format(rows[1].r)+" "+unit+".";
  if(rows.length<2)text+=" Другие точки в это время ещё не замерены — сравнение неполное.";
  if(b.t.min<3*60)text+=" Данных мало, это ориентир, не прогноз.";
  return{title:b.id+" · "+pointName(b.id),text};
}
// ---- v0.2: замер на точке секундомером. Идущий замер хранится отдельно и переживает закрытие приложения.
const SHIFT_KEY=NAV_KEY+":shift";
let shift=null;try{shift=JSON.parse(localStorage.getItem(SHIFT_KEY)||"null")}catch(e){}
const saveShift=()=>{try{shift?localStorage.setItem(SHIFT_KEY,JSON.stringify(shift)):localStorage.removeItem(SHIFT_KEY)}catch(e){}};
const mmss=ms=>{const m=Math.floor(ms/60000),h=Math.floor(m/60);return h?h+":"+String(m%60).padStart(2,"0")+" ч":m+":"+String(Math.floor(ms/1000)%60).padStart(2,"0")};
function renderShift(){const on=!!shift;$("shiftIdle").hidden=on;$("shiftRun").hidden=!on;if(!on)return;
  $("shiftWhere").textContent=shift.point+" · "+pointName(shift.point);$("nOffer").textContent=shift.offers;$("nMuc").textContent=shift.airport;$("shiftTime").textContent=mmss(Date.now()-shift.t0);$("cUndo").disabled=!shift.hist.length}
setInterval(()=>{if(shift)$("shiftTime").textContent=mmss(Date.now()-shift.t0)},1000);
$("shiftStart").onclick=()=>{shift={point:$("shiftPoint").value,t0:Date.now(),date:dateBerlin(),time:timeBerlin(),offers:0,airport:0,hist:[]};saveShift();$("shiftStatus").textContent="";renderShift()};
$("cOffer").onclick=()=>{shift.offers++;shift.hist.push("o");saveShift();renderShift()};
$("cMuc").onclick=()=>{shift.offers++;shift.airport++;shift.hist.push("m");saveShift();renderShift()};
$("cUndo").onclick=()=>{const x=shift.hist.pop();if(x==="o")shift.offers--;if(x==="m"){shift.offers--;shift.airport--}saveShift();renderShift()};
let lastShiftId=null;
function endShift(took){
  let min=Math.max(1,Math.round((Date.now()-shift.t0)/60000));
  if(min>240){const v=prompt("Замер идёт "+format(min/60)+" ч — возможно, забыли остановить. Сколько минут вы реально были свободны онлайн?",String(min));if(v===null)return;const n=Math.round(Number(v));if(!(n>0&&n<=1440))return alert("Нужно число минут от 1 до 1440.");min=n}
  const offers=Math.max(shift.offers,took?1:0);
  const row={date:shift.date,time:shift.time,point:shift.point,minutes:String(min),offers:String(offers),airport:String(shift.airport),accepted:took?"1":"0",completed:took?"1":"0",category:"Все",revenue:"",note:"секундомер",id:stamp()};
  data.logs.push(row);save();lastShiftId=row.id;shift=null;saveShift();renderShift();renderStats();
  $("shiftStatus").innerHTML="Записано: "+esc(row.point)+", "+min+" мин, "+offers+" предл., "+row.airport+" в MUC"+(took?", заказ взят":"")+". <a href=\"#\" id=\"shiftUndo\">Отменить запись</a>";
  $("shiftUndo").onclick=e=>{e.preventDefault();data.logs=data.logs.filter(l=>l.id!==lastShiftId);save();renderStats();$("shiftStatus").textContent="Запись удалена."};
}
$("shiftTook").onclick=()=>endShift(true);$("shiftLeft").onclick=()=>endShift(false);
renderAll();renderShift();
