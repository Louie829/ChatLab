import {Client,benchmark,csv,totals} from "./transport.mjs";
const el = id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const guest=query.get("side")==="B" && /^[\w-]{1,70}$/.test(query.get("room")||"");
let room=guest?query.get("room"):crypto.randomUUID();
let mode=query.get("mode")==="poll"?"poll":"ws";
let side=guest?"B":"both";
let other=null;
let clients=[];
let last=null;
let results=null;
let testing=false;
const time=v=>Number.isFinite(v)?v.toFixed(2)+" ms":"—";
const bytes=v=>v.toLocaleString("zh-TW")+" B";
if (guest && ["500","1000","2000"].includes(query.get("interval"))) el("interval").value=query.get("interval");
function updateStats() {
  const s=totals(clients);
  el("httpCount").textContent=s.get+s.post;
  el("frameCount").textContent=s.sent+s.received;
  el("traffic").textContent=bytes(s.bytes);
  el("latest").textContent=time(last);
}
function makePeer(id) {
  const joined=performance.timeOrigin+performance.now();
  const node=el("chatPanel").content.firstElementChild.cloneNode(true);
  el("panels").append(node);
  node.classList.add(id);
  const name=id==="A"?"甲同學":"乙同學";
  const peer=id==="A"?"乙同學":"甲同學";
  node.querySelector(".avatar").textContent=id;
  node.querySelector("h3").textContent=name;
  const state=node.querySelector(".state");
  const messages=node.querySelector(".messages");
  const input=node.querySelector("input");
  const send=node.querySelector("form button");
  input.placeholder="以"+name+"的身分傳訊息";
  input.setAttribute("aria-label",input.placeholder);
  const intro=document.createElement("div");
  intro.className="suggest";
  intro.textContent="傳一則訊息給"+peer;
  const sample=document.createElement("button");
  sample.textContent=id==="A"?"下課要一起吃午餐嗎？":"好啊，校門口見！";
  sample.disabled=true;
  intro.append(sample);
  messages.append(intro);
  function onState(online) {
    state.classList.toggle("up",online);
    state.textContent=online?(mode==="ws"?"已連線":"輪詢中"):"正在連線";
    send.disabled=sample.disabled=!online;
  }
  function onMessage(item,receiver,received) {
    intro.remove();
    const mine=receiver===item.from;
    const bubble=document.createElement("div");
    bubble.className="bubble"+(mine?" mine":"");
    const body=document.createElement("span");
    body.textContent=item.text;
    const label=document.createElement("small");
    if (item.sent < joined) label.textContent="先前訊息";
    else if (mine) label.textContent="已送達伺服器";
    else {
      const delay=Math.max(0,received-item.sent);
      last=delay;
      label.textContent=peer+"　收到延遲 "+time(delay);
    }
    bubble.append(body,label);
    messages.append(bubble);
    messages.scrollTop=messages.scrollHeight;
    updateStats();
  }
  const client=new Client({origin:location.origin,room,side:id,mode,
    interval:Number(el("interval").value),onState,onMessage});
  async function submit(value) {
    const message=value.trim();
    if (!message) return;
    try {
      el("chatAlert").textContent="";
      await client.send(message);
      if (value===input.value) input.value="";
      input.focus();
    } catch (error) {
      el("chatAlert").textContent=error.message;
    }
  }
  sample.onclick=()=>submit(sample.textContent);
  node.querySelector("form").onsubmit=e=>{e.preventDefault();submit(input.value);};
  return client;
}
function stopChat() {
  clients.forEach(client=>client.stop());
  clients=[];
}
function openChat(newRoom=true) {
  stopChat();
  last=null;
  if (newRoom) room=crypto.randomUUID();
  el("panels").replaceChildren();
  el("panels").classList.toggle("single",side!=="both");
  el("chatHeading").textContent=side==="both"?"兩個人，兩種收訊方式":side==="A"?"甲同學的視窗":"乙同學的視窗";
  el("hint").textContent=side==="both"?"左右兩端各自連到同一台伺服器。試著從其中一邊送出訊息。":"兩個視窗在同一個房間。統計只計算本視窗，請在接收端查看延遲。";
  el("split").hidden=guest;
  el("split").textContent=side==="both"?"分開視窗":"回到雙欄";
  el("reset").hidden=side!=="both";
  el("benchTab").disabled=side!=="both";
  el("interval").disabled=side!=="both";
  el("pollField").hidden=mode==="ws";
  el("explain").textContent=mode==="ws"?"連線建立後，伺服器一收到訊息就主動推送。":"即使沒有人說話，兩端仍會定期向伺服器查詢。";
  for(const name of ["ws","poll"]) {
    el(name).classList.toggle("active",mode===name);
    el(name).setAttribute("aria-pressed",String(mode===name));
    el(name).disabled=side!=="both" && mode!==name;
  }
  el("chatAlert").textContent="";
  clients=(side==="both"?["A","B"]:[side]).map(makePeer);
  clients.forEach(client=>client.start());
  updateStats();
}
function openSplit() {
  if (side==="both") {
    const params=new URLSearchParams({room,mode,interval:el("interval").value,side:"B"});
    other=window.open("/?"+params,"lab"+room,"popup,width=760,height=820");
    if (!other) {el("chatAlert").textContent="請允許此本機網頁開啟彈出視窗，或使用雙欄模式。";return;}
    side="A";
  } else {
    if (other && !other.closed) other.close();
    side="both";
  }
  openChat(false);
}
el("split").onclick=openSplit;
el("interval").onchange=()=>openChat();
for (const name of ["ws","poll"]) el(name).onclick=()=>{
  if (mode===name || side!=="both") return;
  mode=name;openChat();
};
el("reset").onclick=()=>openChat();
el("help").onclick=()=>el("guide").showModal();
el("closeHelp").onclick=()=>el("guide").close();
function page(isChat) {
  if (testing || el("chat").hidden===!isChat) return;
  el("chat").hidden=!isChat;
  el("bench").hidden=isChat;
  for (const name of ["chatTab","benchTab"]) {
    const active=(name==="chatTab")===isChat;
    el(name).classList.toggle("active",active);
    el(name).setAttribute("aria-pressed",String(active));
  }
  if (isChat) openChat();
  else {stopChat();draw();}
}
el("chatTab").onclick=()=>page(true);
el("benchTab").onclick=()=>page(false);
window.addEventListener("pagehide",stopChat);
window.addEventListener("pageshow",e=>{if(e.persisted && !el("chat").hidden)openChat(false);});
setInterval(()=>{
  if (side==="A" && other?.closed) {side="both";openChat(false);}
  if (!el("chat").hidden) updateStats();
},250);
function fillTable() {
  const body=el("resultsTable");
  body.replaceChildren();
  const fields=[
    ["成功收訊",r=>r.latency.count+" / 20"],
    ["平均延遲",r=>time(r.latency.mean)],
    ["P95 延遲",r=>time(r.latency.p95)],
    ["閒置 5 秒的 GET",r=>r.idle.get],
    ["閒置 JSON",r=>bytes(r.idle.bytes)],
    ["傳訊 GET + POST",r=>r.active.get+" + "+r.active.post],
    ["WS 送出 + 收到",r=>r.active.sent+" + "+r.active.received],
    ["傳訊 JSON",r=>bytes(r.active.bytes)],
    ["恢復後補收時間",r=>time(r.recovery)]
  ];
  for (const [label,render] of fields) {
    const row=body.insertRow();
    const head=document.createElement("th");head.scope="row";head.textContent=label;row.append(head);
    for (let i=0;i<2;i++) row.insertCell().textContent=results?render(results[i]):"—";
  }
}
function draw() {
  if (!results || el("bench").hidden) return;
  const canvas=el("plot"), w=canvas.clientWidth,h=canvas.clientHeight;
  const scale=window.devicePixelRatio||1;
  canvas.width=w*scale;canvas.height=h*scale;
  const c=canvas.getContext("2d");c.scale(scale,scale);
  const step=Math.max(1,Math.ceil(Math.max(...results.flatMap(r=>r.delays).filter(Number.isFinite))/4));
  const x=i=>58+i*(w-78)/19;
  const y=v=>h-34-(h-63)*v/(step*4);
  c.font="13px system-ui";c.fillStyle="#526682";c.textAlign="right";
  for(let k=0;k<5;k++){
    c.fillText(k*step,47,y(k*step)+4);
    c.beginPath();c.moveTo(57,y(k*step));c.lineTo(w-17,y(k*step));
    c.strokeStyle="#d6e0ea";c.stroke();
  }
  c.fillText("ms",47,13);
  c.textAlign="center";
  for(let i=0;i<20;i++) if(w>580 || i===0 || (i+1)%5===0) c.fillText(i+1,x(i),h-9);
  results.forEach((run,g)=>{
    c.strokeStyle=c.fillStyle=g?"#027969":"#174fcb";c.lineWidth=2.6;c.beginPath();
    run.delays.forEach((v,i)=>{
      if(v===null) return;
      if(i===0 || run.delays[i-1]===null) c.moveTo(x(i),y(v));
      else c.lineTo(x(i),y(v));
    });
    c.stroke();
    run.delays.forEach((v,i)=>{
      if (v===null) return;
      c.save();c.translate(x(i),y(v));c.beginPath();
      if (g) {c.rotate(Math.PI/4);c.rect(-3.5,-3.5,7,7);}
      else c.arc(0,0,4,0,2*Math.PI);
      c.fill();c.restore();
    });
  });
}
window.addEventListener("resize",draw);
let backgrounded=false;
document.addEventListener("visibilitychange",()=>{if(testing && document.hidden) backgrounded=true;});
el("run").onclick=async()=>{
  if (testing) return;
  testing=true;backgrounded=false;
  results=null;fillTable();
  el("verdict").textContent="";
  el("plot").hidden=true;el("empty").hidden=false;
  el("progress").hidden=false;
  for (const id of ["chatTab","download","run","rate"]) el(id).disabled=true;
  try {
    const rate=Number(el("rate").value);
    el("pollName").textContent="HTTP 輪詢（"+rate/1000+" 秒）";
    const output=await benchmark(location.origin,rate,(label,value)=>{
      el("progress").value=value;el("progressLabel").textContent=label;
    });
    if (backgrounded) throw Error("測試時曾切到背景，瀏覽器可能延後計時。請保持本頁在前景再測一次。");
    results=output;
    el("plot").hidden=false;el("empty").hidden=true;
    const [ws,poll]=results;
    el("verdict").textContent="WebSocket 平均 "+time(ws.latency.mean)+"，HTTP 輪詢平均 "+time(poll.latency.mean)+"。橫軸為第 1 至 20 則訊息。";
    fillTable();draw();el("download").disabled=false;
  } catch (error) {el("progressLabel").textContent=error.message;}
  finally {
    testing=false;el("progress").hidden=true;
    for (const id of ["chatTab","run","rate"]) el(id).disabled=false;
  }
};
el("download").onclick=()=>{
  if (!results) return;
  const href=URL.createObjectURL(new Blob([csv(results)],{type:"text/csv;charset=utf-8"}));
  const link=document.createElement("a");link.href=href;link.download="ChatLab-"+results[0].interval+"ms-"+Date.now()+".csv";
  link.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
};
fillTable();
openChat(false);
