// Local classroom server. Each room retains its most recent 300 messages in memory.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const WebSocket = require("faye-websocket");

const port = Number(process.env.CHAT_PORT || 8766);
const base = "http://127.0.0.1:" + port;
const rooms = new Map();
const types = { ".html":"text/html", ".css":"text/css", ".mjs":"text/javascript" };
const assets = new Map();
for (const name of fs.readdirSync(path.join(__dirname, "public"))) {
  const type = types[path.extname(name)];
  if (type) assets.set("/" + name, { type, data:fs.readFileSync(path.join(__dirname,"public",name)) });
}

function roomFor(url) {
  const name = url.searchParams.get("room");
  if (!name || !/^[a-zA-Z0-9_-]{1,70}$/.test(name)) return null;
  if (!rooms.has(name)) rooms.set(name,{ sequence:0, log:[], sockets:new Set() });
  const room = rooms.get(name);
  room.touched = Date.now();
  return room;
}
setInterval(() => {
  for (const [name,room] of rooms) {
    if (!room.sockets.size && Date.now()-room.touched > 3600000) rooms.delete(name);
  }
},60000).unref();

function publish(room, data) {
  if (!data || !["A","B"].includes(data.from) || typeof data.text !== "string" ||
      !data.text.trim() || data.text.length > 400 || !Number.isFinite(data.sent) ||
      typeof data.key !== "string" || !/^[\w-]{1,64}$/.test(data.key)) throw Error("invalid message");
  if (room.log.some(item => item.key === data.key)) return;
  const message = { id:++room.sequence, key:data.key, from:data.from, text:data.text, sent:data.sent };
  room.log.push(message);
  if (room.log.length > 300) room.log.shift();
  const frame = JSON.stringify(message);
  for (const socket of room.sockets) socket.send(frame);
}
function unread(room,url) {
  const cursor = Number(url.searchParams.get("after") || 0);
  if (!Number.isSafeInteger(cursor) || cursor < 0) return [];
  return room.log.filter(m => m.id > cursor);
}
function allowed(req) {
  return req.headers.host === "127.0.0.1:"+port && (!req.headers.origin || req.headers.origin === base)
    && !["cross-site","same-site"].includes(req.headers["sec-fetch-site"]);
}
const server = http.createServer(async (req,res) => {
  res.setHeader("Cache-Control","no-store");
  res.setHeader("X-Content-Type-Options","nosniff");
  const reply = (code,obj) => {
    res.writeHead(code,{"Content-Type":"application/json; charset=utf-8"});
    res.end(JSON.stringify(obj));
  };
  if (!allowed(req)) return reply(403,{error:"local only"});
  const url = new URL(req.url,base);
  const asset = assets.get(url.pathname === "/" ? "/index.html" : url.pathname);
  if (req.method==="GET" && asset) {
    res.writeHead(200,{"Content-Type":asset.type+"; charset=utf-8"});
    return res.end(asset.data);
  }
  if (url.pathname!=="/messages") return reply(404,{error:"not found"});
  const room = roomFor(url);
  if (!room) return reply(400,{error:"room"});
  if (req.method==="GET") return reply(200,unread(room,url));
  if (req.method!=="POST" || !req.headers["content-type"]?.startsWith("application/json")) {
    return reply(400,{error:"expected JSON"});
  }
  try {
    let raw = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 8192) return reply(413,{error:"too long"});
    }
    publish(room,JSON.parse(raw));
    reply(200,{ok:true});
  } catch { reply(400,{error:"bad message"}); }
});
server.on("upgrade",(req,stream,head)=>{
  const url = new URL(req.url,base);
  if (!allowed(req) || url.pathname!=="/live" || !WebSocket.isWebSocket(req)) return stream.destroy();
  const room = roomFor(url);
  if (!room) return stream.destroy();
  const socket = new WebSocket(req,stream,head,null,{maxLength:8192});
  room.sockets.add(socket);
  socket.on("close",()=>room.sockets.delete(socket));
  socket.on("error",()=>room.sockets.delete(socket));
  socket.on("message",e=>{
    try { publish(room,JSON.parse(e.data)); }
    catch { socket.close(4000,"Invalid message"); }
  });
  for (const item of unread(room,url)) socket.send(JSON.stringify(item));
});
server.on("error",err=>{
  console.error(err.code==="EADDRINUSE" ? "Port in use. Close the earlier server or set CHAT_PORT." : err.message);
  process.exitCode=1;
});
server.listen(port,"127.0.0.1",()=>{
  console.log("Chat Lab  |  "+base+"/\nLeave this window open. Press Ctrl+C to stop.");
  if (process.argv.includes("--open")) {
    const opener = spawn("rundll32.exe",["url.dll,FileProtocolHandler",base+"/"],{windowsHide:true,stdio:"ignore"});
    opener.on("error",()=>console.log("Open the address above in Chrome."));
  }
});
