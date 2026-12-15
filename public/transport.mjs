// Used by the browser and the stand-alone Node benchmark.
const encoder = new TextEncoder();
export const now = () => performance.timeOrigin + performance.now();
export const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
export function emptyStats() {
  return {get:0,post:0,upgrades:0,sent:0,received:0,bytes:0};
}
export class Client {
  constructor({origin,room,side,mode,interval,onMessage,onState=()=>{}}) {
    Object.assign(this,{origin,room,side,mode,interval,onMessage,onState});
    this.after = 0;
    this.stats = emptyStats();
    this.running = false;
    this.online = false;
    this.generation = 0;
  }
  state(online) {
    this.online=online;
    this.onState(online);
  }
  start() {
    if (this.running) return;
    this.running = true;
    this.generation++;
    if (this.mode==="ws") this.connect();
    else {
      this.poll();
      this.timer=setInterval(()=>this.poll(),this.interval);
    }
  }
  stop() {
    this.running=false;
    this.generation++;
    clearInterval(this.timer);
    clearTimeout(this.retry);
    this.controller?.abort();
    this.controller=null;
    this.socket?.close();
    this.socket=null;
    this.state(false);
  }
  accept(item) {
    if (item.id<=this.after) return;
    this.after=item.id;
    this.onMessage(item,this.side,now());
  }
  connect() {
    const wsUrl = this.origin.replace(/^http/,"ws")+"/live?room="+this.room+"&after="+this.after;
    const socket = new WebSocket(wsUrl);
    this.stats.upgrades++;
    this.socket = socket;
    socket.onopen = () => {
      if (socket===this.socket) this.state(true);
    };
    socket.onmessage = e => {
      if (socket!==this.socket) return;
      this.stats.received++;
      this.stats.bytes+=encoder.encode(e.data).length;
      this.accept(JSON.parse(e.data));
    };
    socket.onerror = () => { if (socket===this.socket) this.state(false); };
    socket.onclose = () => {
      if (!this.running || socket!==this.socket) return;
      this.state(false);
      this.retry=setTimeout(()=>this.connect(),750);
    };
  }
  async poll() {
    if (this.controller || !this.running) return;
    const controller = new AbortController();
    this.controller=controller;
    const timeout = setTimeout(()=>controller.abort(),3500);
    try {
      const stats=this.stats;
      stats.get++;
      const res=await fetch(this.origin+"/messages?room="+this.room+"&after="+this.after,
        {signal:controller.signal,cache:"no-store"});
      if (!res.ok) throw Error("HTTP "+res.status);
      const raw=await res.text();
      if (controller!==this.controller) return;
      stats.bytes+=encoder.encode(raw).length;
      const list=JSON.parse(raw);
      this.state(true);
      for (const item of list) this.accept(item);
    } catch {
      if (controller===this.controller) this.state(false);
    } finally {
      clearTimeout(timeout);
      if (this.controller===controller) this.controller=null;
    }
  }
  async send(text,key=crypto.randomUUID()) {
    if (!this.online || !this.running) throw Error("連線尚未就緒");
    const data=JSON.stringify({key,from:this.side,text,sent:now()});
    const stats=this.stats;
    if (this.mode==="ws") {
      if (this.socket?.readyState!==1) throw Error("連線已中斷");
      this.socket.send(data);
      stats.sent++;
      stats.bytes+=encoder.encode(data).length;
    } else {
      stats.post++;
      stats.bytes+=encoder.encode(data).length;
      const res=await fetch(this.origin+"/messages?room="+this.room,{
        method:"POST",body:data,headers:{"Content-Type":"application/json"},signal:AbortSignal.timeout(3500)
      });
      if (!res.ok) throw Error("傳送失敗，請再試一次");
      stats.bytes+=encoder.encode(await res.text()).length;
    }
    return key;
  }
}
export function totals(clients) {
  const combined=emptyStats();
  for (const client of clients) {
    for (const key of Object.keys(combined)) combined[key]+=client.stats[key];
  }
  return combined;
}
export function summary(values) {
  const sorted=values.filter(Number.isFinite).sort((a,b)=>a-b);
  if (!sorted.length) return {count:0,mean:null,p95:null};
  return {count:sorted.length,mean:sorted.reduce((sum,v)=>sum+v,0)/sorted.length,
    p95:sorted[Math.ceil(sorted.length*0.95)-1]};
}
async function waitFor(test,ms) {
  const end=performance.now()+ms;
  while (!test() && performance.now()<end) await sleep(10);
  return test();
}
export async function benchmark(origin,interval=1000,update=()=>{}) {
  const created = new Date().toISOString();
  const rounds=["ws","poll"].map(mode=>{
    const room=crypto.randomUUID();
    const delays=Array(20).fill(null);
    const run={mode,interval,delays,created,recovery:null};
    function onMessage(message,side,received) {
      if (side!=="B" || message.from!=="A") return;
      if (message.key==="restore") run.recovery=received-run.resumed;
      else if (message.key.startsWith("measurement-")) {
        const index=Number(message.key.slice(12));
        if (index<20 && run.collecting) delays[index]=Math.max(0,received-message.sent);
      }
    }
    const clients=["A","B"].map(side=>new Client({origin,room,mode,side,interval,onMessage}));
    return {run,clients};
  });
  const all=rounds.flatMap(r=>r.clients);
  function resetStats() { for (const client of all) client.stats=emptyStats(); }
  try {
    update("建立兩組連線",1);
    all.forEach(client=>client.start());
    if (!await waitFor(()=>all.every(c=>c.online),4500)) throw Error("無法建立測試連線，請確認伺服器仍在執行。");
    await sleep(180);
    resetStats();
    update("閒置測試，等待 5 秒",8);
    await sleep(5000);
    for (const {clients,run} of rounds) {
      run.idle=totals(clients);
      run.collecting=true;
    }
    resetStats();
    const start=performance.now();
    for (let i=0;i<20;i++) {
      await sleep(Math.max(0,start+100+i*470-performance.now()));
      update("傳送第 "+(i+1)+" / 20 則訊息",30+2.5*i);
      await Promise.all(rounds.map(({clients})=>clients[0].send("測試訊息 "+String(i+1).padStart(2,"0"),"measurement-"+i)));
    }
    update("等候兩端收完訊息",81);
    await sleep(Math.max(0,start+12000-performance.now()));
    for (const {clients,run} of rounds) {
      run.active=totals(clients);
      run.collecting=false;
      run.latency=summary(run.delays);
      clients[1].stop();
    }
    update("暫停乙端 2 秒，測試重新連線",89);
    await sleep(400);
    await Promise.all(rounds.map(({clients})=>clients[0].send("恢復連線測試","restore")));
    await sleep(1600);
    for (const {clients,run} of rounds) {
      run.resumed=now();
      clients[1].start();
    }
    await waitFor(()=>rounds.every(r=>r.run.recovery!==null),4500);
    update("測試完成",100);
    return rounds.map(({run})=>run);
  } finally {
    all.forEach(client=>client.stop());
  }
}
export function csv(results) {
  const rows=[["開始時間 UTC","輪詢設定 ms","模式","序號","延遲 ms","閒置 GET","閒置 JSON B","對話 GET","對話 POST","WS 送出","WS 收到","對話 JSON B","恢復後補收 ms"]];
  for (const run of results) {
    const a=run.active;
    run.delays.forEach((delay,i)=>rows.push([run.created,run.interval,run.mode,i+1,
      delay===null?"未收到":delay.toFixed(3),run.idle.get,run.idle.bytes,a.get,a.post,a.sent,a.received,a.bytes,
      run.recovery===null?"未收到":run.recovery.toFixed(3)]));
  }
  return "\uFEFF"+rows.map(row=>row.join(",")).join("\r\n")+"\r\n";
}
