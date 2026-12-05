
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e6 });
const DATA_DIR = process.env.DATA_DIR || (process.env.DATA_FILE ? path.dirname(process.env.DATA_FILE) : __dirname);
fs.mkdirSync(DATA_DIR, { recursive: true });
const USERS_FILE = path.join(DATA_DIR, "users.json");
const MESSAGES_FILE = process.env.DATA_FILE || path.join(DATA_DIR, "messages.json");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const SECRET = process.env.ORBIT_SECRET || "change-this-secret-before-public-deployment-" + crypto.randomBytes(24).toString("hex");
const COOKIE = "orbit_session";

function readArray(file) {
  try { const data = JSON.parse(fs.readFileSync(file, "utf8")); return Array.isArray(data) ? data : []; }
  catch { return []; }
}
let users = readArray(USERS_FILE);
let messages = readArray(MESSAGES_FILE);
function persist(file, data) {
  const temp = file + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(temp, file);
}
function saveUsers(){ persist(USERS_FILE, users); }
function saveMessages(){ persist(MESSAGES_FILE, messages); }
const clean = (v, max=80) => String(v ?? "").trim().replace(/\s+/g," ").slice(0,max);
const safeUser = u => ({ id:u.id, username:u.username, avatar:u.avatar || "", publicKey:u.publicKey || "", createdAt:u.createdAt });
function passwordHash(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}
function sign(value) {
  const body = Buffer.from(JSON.stringify(value)).toString("base64url");
  const sig = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  return body + "." + sig;
}
function verify(token) {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", SECRET).update(body).digest();
  let actual;
  try { actual = Buffer.from(sig, "base64url"); } catch { return null; }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (payload.exp < Date.now()) return null;
    return users.find(u => u.id === payload.uid) || null;
  } catch { return null; }
}
function cookies(req) {
  return Object.fromEntries(String(req.headers.cookie || "").split(";").map(x=>x.trim()).filter(Boolean).map(x=>{
    const i=x.indexOf("="); return [x.slice(0,i), decodeURIComponent(x.slice(i+1))];
  }));
}
function userFromReq(req){ return verify(cookies(req)[COOKIE]); }
function auth(req,res,next){
  const user=userFromReq(req);
  if(!user) return res.status(401).json({error:"Войди в аккаунт."});
  req.user=user; next();
}
function setSession(res,user){
  const token=sign({uid:user.id,exp:Date.now()+1000*60*60*24*30});
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${secure}`);
}
function clearSession(res){
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`);
}
function dmId(a,b){ return "dm:" + [a,b].sort().join(":"); }
function canReadChat(user,chatId){
  if(chatId==="room:general") return true;
  if(!chatId.startsWith("dm:")) return false;
  return chatId.slice(3).split(":").includes(user.id);
}
function userByName(name){return users.find(u=>u.username.toLowerCase()===clean(name,24).toLowerCase());}

app.use(express.json({limit:"1mb"}));
app.use("/uploads", express.static(UPLOAD_DIR, { fallthrough:false, maxAge:"1h" }));
app.use(express.static(path.join(__dirname,"public")));

app.post("/api/register",(req,res)=>{
  const username=clean(req.body.username,24);
  const password=String(req.body.password||"");
  if(!/^[\p{L}\p{N}_-]{3,24}$/u.test(username)) return res.status(400).json({error:"Имя: 3–24 символа, буквы, цифры, _ или -."});
  if(password.length<8 || password.length>128) return res.status(400).json({error:"Пароль должен содержать от 8 до 128 символов."});
  if(userByName(username)) return res.status(409).json({error:"Это имя уже занято."});
  const salt=crypto.randomBytes(16).toString("hex");
  const user={id:crypto.randomUUID(),username,salt,passwordHash:passwordHash(password,salt),contacts:[],createdAt:new Date().toISOString(),avatar:""};
  users.push(user); saveUsers(); setSession(res,user);
  res.json({user:safeUser(user)});
});
app.post("/api/login",(req,res)=>{
  const user=userByName(req.body.username);
  if(!user || passwordHash(String(req.body.password||""),user.salt)!==user.passwordHash)
    return res.status(401).json({error:"Неверное имя пользователя или пароль."});
  setSession(res,user); res.json({user:safeUser(user)});
});
app.post("/api/logout",(req,res)=>{clearSession(res);res.json({ok:true});});
app.put("/api/keys",auth,(req,res)=>{
  const key=String(req.body.publicKey||"");
  if(key.length>2000) return res.status(400).json({error:"Некорректный ключ."});
  req.user.publicKey=key; saveUsers(); res.json({ok:true});
});
app.patch("/api/avatar",auth,(req,res)=>{
  const avatar=String(req.body.avatar||"");
  if(avatar && (!avatar.startsWith("/uploads/") || avatar.length>300)) return res.status(400).json({error:"Некорректная аватарка."});
  req.user.avatar=avatar; saveUsers();
  io.to("user:"+req.user.id).emit("profile-updated",safeUser(req.user));
  res.json({user:safeUser(req.user)});
});
app.get("/api/me",auth,(req,res)=>{
  const contacts=req.user.contacts.map(id=>users.find(u=>u.id===id)).filter(Boolean).map(safeUser);
  res.json({user:safeUser(req.user),contacts});
});
app.get("/api/users/search",auth,(req,res)=>{
  const q=clean(req.query.q,24).toLowerCase();
  if(q.length<2) return res.json({users:[]});
  const found=users.filter(u=>u.id!==req.user.id && u.username.toLowerCase().includes(q)).slice(0,10).map(safeUser);
  res.json({users:found});
});
app.post("/api/contacts",auth,(req,res)=>{
  const target=userByName(req.body.username);
  if(!target) return res.status(404).json({error:"Пользователь не найден."});
  if(target.id===req.user.id) return res.status(400).json({error:"Нельзя добавить самого себя."});
  if(!req.user.contacts.includes(target.id)){req.user.contacts.push(target.id);saveUsers();}
  if(!target.contacts.includes(req.user.id)){target.contacts.push(req.user.id);saveUsers();}
  // Notify both users so the new contact appears without refreshing the page.
  io.to("user:"+target.id).emit("contacts-updated");
  io.to("user:"+req.user.id).emit("contacts-updated");
  res.json({contact:safeUser(target)});
});
app.delete("/api/contacts/:id",auth,(req,res)=>{
  req.user.contacts=req.user.contacts.filter(id=>id!==req.params.id);saveUsers();res.json({ok:true});
});
app.get("/api/messages/:chatId",auth,(req,res)=>{
  const chatId=decodeURIComponent(req.params.chatId);
  if(!canReadChat(req.user,chatId)) return res.status(403).json({error:"Нет доступа к этому чату."});
  res.json({messages:messages.filter(m=>m.chatId===chatId).slice(-150)});
});

const allowedMimes = new Set([
 "image/jpeg","image/png","image/gif","image/webp","application/pdf",
 "text/plain","application/zip",
 "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
 "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
]);
const storage=multer.diskStorage({
 destination:(req,file,cb)=>cb(null,UPLOAD_DIR),
 filename:(req,file,cb)=>cb(null,crypto.randomUUID()+path.extname(file.originalname).toLowerCase().slice(0,10))
});
const upload=multer({storage,limits:{fileSize:10*1024*1024},fileFilter:(req,file,cb)=>{
 if(!allowedMimes.has(file.mimetype)) return cb(new Error("Этот тип файла пока не поддерживается."));
 cb(null,true);
}});
app.post("/api/upload",auth,(req,res)=>{
 upload.single("file")(req,res,err=>{
   if(err) return res.status(400).json({error:err.message});
   if(!req.file) return res.status(400).json({error:"Файл не выбран."});
   res.json({file:{url:"/uploads/"+req.file.filename,name:path.basename(req.file.originalname).slice(0,120),mime:req.file.mimetype,size:req.file.size}});
 });
});

function socketUser(socket){
  const raw=socket.handshake.headers.cookie||"";
  const cookie=Object.fromEntries(raw.split(";").map(x=>x.trim()).filter(Boolean).map(x=>{const i=x.indexOf("=");return [x.slice(0,i),decodeURIComponent(x.slice(i+1))]}));
  return verify(cookie[COOKIE]);
}
function publishPresence(){
  const online=[...new Set([...io.sockets.sockets.values()].map(s=>s.data.user?.id).filter(Boolean))];
  io.emit("online-users",online);
}
io.on("connection",socket=>{
  const user=socketUser(socket);
  if(!user){socket.disconnect(true);return;}
  socket.data.user=user;
  socket.join("user:"+user.id);
  socket.join("room:general");
  publishPresence();

  socket.on("open-chat",(chatId,done=()=>{})=>{
    if(!canReadChat(user,chatId)) return done({error:"Нет доступа к этому чату."});
    if(chatId.startsWith("dm:")){
      const ids=chatId.slice(3).split(":");
      if(ids.length!==2 || !ids.includes(user.id)) return done({error:"Некорректный личный чат."});
      const other=users.find(u=>u.id===ids.find(id=>id!==user.id));
      if(!other || !user.contacts.includes(other.id)) return done({error:"Сначала добавь пользователя в контакты."});
    }
    socket.data.activeChat=chatId; socket.join(chatId); done({ok:true});
  });
  socket.on("send-message",(payload,done=()=>{})=>{
    const chatId=String(payload?.chatId||"");
    const text=clean(payload?.text,6000);
    const file=payload?.file;
    if(!canReadChat(user,chatId) || socket.data.activeChat!==chatId) return done({error:"Сначала открой чат."});
    if(!text && !file) return done({error:"Пустое сообщение."});
    if(file && (typeof file.url!=="string" || !file.url.startsWith("/uploads/"))) return done({error:"Недопустимый файл."});
    const message={id:crypto.randomUUID(),chatId,from:safeUser(user),text,file:file||null,reactions:{},createdAt:new Date().toISOString()};
    messages.push(message);if(messages.length>20000)messages=messages.slice(-20000);saveMessages();
    if (chatId === "room:general") {
      io.to(chatId).emit("new-message", message);
    } else {
      const ids = chatId.slice(3).split(":");
      ids.forEach(id => io.to("user:" + id).emit("new-message", message));
    }
    done({ok:true});
  });
  socket.on("reaction",(payload,done=()=>{})=>{
    const {chatId,messageId,emoji}=payload||{};
    const allowed=["👍","❤️","😂","🔥","😮","👏"];
    if(!allowed.includes(emoji)||!canReadChat(user,chatId))return done({error:"Недопустимая реакция."});
    const m=messages.find(x=>x.id===messageId&&x.chatId===chatId);
    if(!m)return done({error:"Сообщение не найдено."});
    m.reactions=m.reactions||{};
    const usersFor=m.reactions[emoji]||[];
    m.reactions[emoji]=usersFor.includes(user.id)?usersFor.filter(id=>id!==user.id):[...usersFor,user.id];
    saveMessages();
    if (chatId === "room:general") io.to(chatId).emit("message-updated", m);
    else chatId.slice(3).split(":").forEach(id => io.to("user:" + id).emit("message-updated", m));
    done({ok:true});
  });
  socket.on("typing",(payload)=>{
    const chatId=String(payload?.chatId||"");
    if(canReadChat(user,chatId)&&socket.data.activeChat===chatId)
      socket.to(chatId).emit("typing",{chatId,username:user.username,isTyping:!!payload.isTyping});
  });
  const relayCall=(event,payload)=>{
    const target=users.find(u=>u.id===String(payload?.to||""));
    if(!target || !user.contacts.includes(target.id)) return;
    io.to("user:"+target.id).emit(event,{from:user.id,username:user.username,...payload});
  };
  socket.on("call-offer",p=>relayCall("call-offer",p));
  socket.on("call-answer",p=>relayCall("call-answer",p));
  socket.on("ice-candidate",p=>relayCall("ice-candidate",p));
  socket.on("call-end",p=>relayCall("call-end",p));
  socket.on("disconnect",publishPresence);
});

const PORT=process.env.PORT||3000;
server.listen(PORT,"0.0.0.0",()=>console.log(`Orbit Messenger is running on http://localhost:${PORT}`));
