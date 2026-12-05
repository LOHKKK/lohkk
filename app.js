
const $=id=>document.getElementById(id);
let socket=null, me=null, contacts=[], activeChat="room:general", activeContact=null, authMode="login", typingTimer=null, identity=null, peer=null, localStream=null, incomingCall=null, pendingIce=[];
const messages=$("messages");
function readJSON(k,f={}){try{return JSON.parse(localStorage.getItem(k))||f}catch{return f}}
function applySettings(s){
 document.body.classList.remove("light","compact","square","christmas","aurora","ocean","lavender","rose");
 if(s.theme==="light")document.body.classList.add("light");
 if(["christmas","aurora","ocean","lavender","rose"].includes(s.theme))document.body.classList.add(s.theme);
 if(s.density==="compact")document.body.classList.add("compact");
 if(s.rounded===false)document.body.classList.add("square");
 document.documentElement.style.setProperty("--accent",s.accent||"#d6a65b");
 document.documentElement.style.setProperty("--font",`${s.fontSize||16}px`);
 $("theme").value=s.theme||"dark";$("accent").value=s.accent||"#d6a65b";$("fontSize").value=String(s.fontSize||16);$("density").value=s.density||"comfortable";$("rounded").checked=s.rounded!==false;
}
applySettings(readJSON("orbit-settings"));
const icon=(name)=>({send:"<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M5 12 20 4l-5 16-3-7-7-1Z' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linejoin='round'/><path d='m12 13 8-9' fill='none' stroke='currentColor' stroke-width='1.8'/></svg>",attach:"<svg viewBox='0 0 24 24' aria-hidden='true'><path d='m8 12.5 7.8-7.8a3.2 3.2 0 0 1 4.5 4.5l-9.9 9.9a5 5 0 0 1-7.1-7.1l9.2-9.2' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round'/></svg>",settings:"<svg viewBox='0 0 24 24' aria-hidden='true'><circle cx='12' cy='12' r='3' fill='none' stroke='currentColor' stroke-width='1.8'/><path d='M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.7 2.9-.2-.1a1.7 1.7 0 0 0-1.9.1 1.7 1.7 0 0 0-.9 1.5v.2H9v-.2a1.7 1.7 0 0 0-.9-1.5 1.7 1.7 0 0 0-1.9-.1l-.2.1-1.7-2.9.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-.9H3v-3.3h.2a1.7 1.7 0 0 0 1.5-.9 1.7 1.7 0 0 0-.3-1.9l-.1-.1L6 5l.2.1a1.7 1.7 0 0 0 1.9-.1A1.7 1.7 0 0 0 9 3.5v-.2h6v.2a1.7 1.7 0 0 0 .9 1.5 1.7 1.7 0 0 0 1.9.1L18 5l1.7 2.9-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5.9h.2v3.3h-.2a1.7 1.7 0 0 0-1.4.9Z' fill='none' stroke='currentColor' stroke-width='1.3' stroke-linejoin='round'/></svg>"})[name];
const initials=n=>(n||"?").trim().slice(0,1).toUpperCase();
async function api(url,opts={}){
 const res=await fetch(url,{...opts,headers:{...(opts.body instanceof FormData?{}:{"Content-Type":"application/json"}),...(opts.headers||{})}});
 const data=await res.json().catch(()=>({error:"Не удалось прочитать ответ сервера."}));
 if(!res.ok)throw new Error(data.error||"Ошибка запроса.");return data;
}
function showAuth(){ $("authModal").classList.remove("hidden"); }
function hideAuth(){ $("authModal").classList.add("hidden"); }
function setAuthMode(mode){
 authMode=mode;const reg=mode==="register";
 $("authTitle").textContent=reg?"Создать аккаунт":"С возвращением";
 $("authDescription").textContent=reg?"Придумай уникальное имя и пароль от 8 символов.":"Войди в свой аккаунт Orbit.";
 $("authSubmit").textContent=reg?"Зарегистрироваться":"Войти";
 $("toggleAuth").textContent=reg?"У меня уже есть аккаунт":"Создать новый аккаунт";
 $("authPassword").autocomplete=reg?"new-password":"current-password";$("authError").textContent="";
}
$("toggleAuth").onclick=()=>setAuthMode(authMode==="login"?"register":"login");
$("authForm").onsubmit=async e=>{
 e.preventDefault();$("authError").textContent="";
 try{
  const result=await api("/api/"+(authMode==="register"?"register":"login"),{method:"POST",body:JSON.stringify({username:$("authUsername").value,password:$("authPassword").value})});
  await initialize(result.user);
 }catch(err){$("authError").textContent=err.message;}
};
async function ensureIdentity(){
 if(!window.crypto?.subtle) throw new Error("Для шифрования нужен современный браузер и HTTPS.");
 const storageKey="orbit-e2ee-key-"+me.id; let saved=readJSON(storageKey,null);
 if(saved){ identity={privateKey:await crypto.subtle.importKey("jwk",saved.privateKey,{name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]),publicKey:saved.publicKey}; }
 else { const pair=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]); const privateKey=await crypto.subtle.exportKey("jwk",pair.privateKey); const publicKey=await crypto.subtle.exportKey("jwk",pair.publicKey); localStorage.setItem(storageKey,JSON.stringify({privateKey,publicKey})); identity={privateKey:pair.privateKey,publicKey}; }
 await api("/api/keys",{method:"PUT",body:JSON.stringify({publicKey:JSON.stringify(identity.publicKey)})});
}
async function chatKey(contact){
 if(!contact?.publicKey) throw new Error("У друга ещё не создан ключ шифрования. Попроси его войти в Orbit заново.");
 const remote=await crypto.subtle.importKey("jwk",JSON.parse(contact.publicKey),{name:"ECDH",namedCurve:"P-256"},false,[]);
 const bits=await crypto.subtle.deriveBits({name:"ECDH",public:remote},identity.privateKey,256);
 const material=await crypto.subtle.importKey("raw",bits,"HKDF",false,["deriveKey"]);
 const salt=new TextEncoder().encode([me.id,contact.id].sort().join(":"));
 return crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt,info:new TextEncoder().encode("Orbit direct message v1")},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
async function encryptText(text,contact){
 if(!contact) return text;
 const key=await chatKey(contact),iv=crypto.getRandomValues(new Uint8Array(12));
 const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(text));
 const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
 return "ORBIT1:"+b64(iv)+"."+b64(cipher);
}
async function decryptText(text,contact){
 if(!text?.startsWith("ORBIT1:")) return text;
 try{const [iv64,data64]=text.slice(7).split(".");const un64=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));const key=await chatKey(contact);const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:un64(iv64)},key,un64(data64));return new TextDecoder().decode(plain);}catch{return "🔒 Не удалось расшифровать сообщение на этом устройстве.";}
}
async function initialize(user){
 me=user;$("messageInput").disabled=false;$("sendBtn").disabled=false;$("myName").textContent=user.username;setAvatar($("avatarBtn"),user);$("myStatus").textContent="в сети";
 hideAuth();
 try{await ensureIdentity();}catch(err){console.warn("E2EE init:",err);}
 const data=await api("/api/me");contacts=data.contacts;me=data.user;renderContacts();
 activeChat="room:general";activeContact=null;
 connectSocket();
}
function connectSocket(){
 if(socket)socket.disconnect();
 socket=io({withCredentials:true});
 socket.on("call-offer",async p=>{incomingCall=p;showCall("Входящий звонок",p.username+" звонит тебе",true);});
 socket.on("call-answer",async p=>{if(peer&&p.answer){await peer.setRemoteDescription(p.answer);await flushIce();$("callStatus").textContent="Звонок активен";}});
 socket.on("ice-candidate",async p=>{if(p.candidate){if(peer?.remoteDescription){try{await peer.addIceCandidate(p.candidate);}catch(e){console.warn(e);}}else pendingIce.push(p.candidate);}});
 socket.on("call-end",()=>endCall(false));
 socket.on("connect",()=>{openChat(activeChat,activeContact);});
 socket.on("connect_error",()=>{$("chatSubtitle").textContent="Проблема соединения. Перезагрузи страницу.";});
 socket.on("new-message",m=>{if(m.chatId===activeChat)addMessage(m);else if(m.from.id!==me.id)notifyMessage(m);});
 socket.on("message-updated",m=>{if(m.chatId===activeChat)replaceMessage(m);});
 socket.on("profile-updated",u=>{if(u.id===me.id){me=u;setAvatar($("avatarBtn"),u);}contacts=contacts.map(c=>c.id===u.id?u:c);renderContacts();});
 socket.on("contacts-updated",async()=>{
  try{
   const data=await api("/api/me");
   contacts=data.contacts;
   renderContacts();
   // Keep the currently open direct chat selected when the contact list refreshes.
   if(activeContact){activeContact=contacts.find(c=>c.id===activeContact.id)||activeContact;}
  }catch(err){console.warn("Не удалось обновить список друзей:",err);}
 });
 socket.on("online-users",ids=>{ $("onlineCount").textContent=ids.length; $("onlineList").innerHTML="";contacts.filter(c=>ids.includes(c.id)).forEach(c=>{const row=document.createElement("div");row.className="online-user";const dot=document.createElement("i");const name=document.createElement("span");name.textContent=c.username;row.append(dot,name);$("onlineList").append(row);});});
 socket.on("typing",d=>{if(d.chatId===activeChat)$("typing").textContent=d.isTyping?`${d.username} печатает…`:"";});
}
function setAvatar(el,user){el.textContent="";if(user?.avatar){const img=document.createElement("img");img.src=user.avatar;img.alt="Аватар";img.className="avatar-image";el.append(img);}else el.textContent=initials(user?.username);}
function renderContacts(){
 $("contactsList").innerHTML="";
 if(!contacts.length){const empty=document.createElement("div");empty.className="empty-small";empty.textContent="Добавь друзей по имени";$("contactsList").append(empty);return;}
 contacts.forEach(c=>{
  const btn=document.createElement("button");btn.className="contact-item"+(activeContact?.id===c.id?" selected":"");
  const av=document.createElement("span");av.className="contact-avatar";setAvatar(av,c);
  const name=document.createElement("span");name.textContent=c.username;btn.append(av,name);
  btn.onclick=()=>openChat(dmId(me.id,c.id),c);$("contactsList").append(btn);
 });
}
function dmId(a,b){return "dm:"+[a,b].sort().join(":")}
async function openChat(chatId,contact){
 activeChat=chatId;activeContact=contact;$("typing").textContent="";
 $("headerTitle").textContent=contact?contact.username:"# Общий чат";$("callBtn").disabled=!contact;
 $("chatSubtitle").textContent=contact?"Личная переписка":"Общий чат Orbit";
 $("generalBtn").classList.toggle("active",!contact);renderContacts();
 if(!socket?.connected){return;}
 socket.emit("open-chat",chatId,async result=>{
  if(result?.error){alert(result.error);return;}
  const data=await api("/api/messages/"+encodeURIComponent(chatId));
  messages.innerHTML="";
  if(!data.messages.length)showWelcome();else data.messages.forEach(addMessage);
 });
}
function showWelcome(){
 const w=document.createElement("div");w.className="welcome";w.innerHTML='<div class="welcome-icon">✦</div><h1>Начните общение</h1><p>Это начало вашей переписки.</p>';messages.append(w);
}
function addMessage(m){
 $("welcome")?.remove();
 const row=document.createElement("div");row.className="message"+(m.from.id===me.id?" mine":"");row.dataset.id=m.id;
 const av=document.createElement("div");av.className="msg-avatar";setAvatar(av,m.from);
 const content=document.createElement("div");content.className="msg-content";
 const meta=document.createElement("div");meta.className="msg-meta";
 const name=document.createElement("b");name.textContent=m.from.id===me.id?"Вы":m.from.username;
 const time=document.createElement("span");time.textContent=new Date(m.createdAt).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});
 meta.append(name,time);content.append(meta);
 if(m.text){const bubble=document.createElement("div");bubble.className="bubble";bubble.textContent=m.text.startsWith("ORBIT1:")?"🔒 Расшифровка…":m.text;content.append(bubble);if(m.text.startsWith("ORBIT1:"))decryptText(m.text,activeContact).then(t=>bubble.textContent=t);}
 if(m.file){const link=document.createElement("a");link.className="file-link";link.href=m.file.url;link.target="_blank";link.rel="noopener";link.textContent=(m.file.mime.startsWith("image/")?"🖼 ":"📎 ")+m.file.name;content.append(link);
  if(m.file.mime.startsWith("image/")){const img=document.createElement("img");img.className="message-image";img.src=m.file.url;img.alt=m.file.name;img.loading="lazy";content.append(img);}}
 const reactions=document.createElement("div");reactions.className="reactions";
 ["👍","❤️","😂","🔥","😮","👏"].forEach(emoji=>{const ids=m.reactions?.[emoji]||[];if(ids.length){const b=document.createElement("button");b.className="reaction";b.textContent=emoji+" "+ids.length;b.onclick=()=>socket.emit("reaction",{chatId:activeChat,messageId:m.id,emoji});reactions.append(b);}});
 const react=document.createElement("button");react.className="react-btn";react.textContent="☺";react.title="Добавить реакцию";
 const picker=document.createElement("span");picker.className="reaction-picker";
 ["👍","❤️","😂","🔥","😮","👏"].forEach(emoji=>{const b=document.createElement("button");b.textContent=emoji;b.onclick=()=>socket.emit("reaction",{chatId:activeChat,messageId:m.id,emoji});picker.append(b);});
 react.onclick=()=>picker.classList.toggle("show");reactions.append(react,picker);content.append(reactions);
 row.append(av,content);messages.append(row);messages.scrollTop=messages.scrollHeight;
}
function replaceMessage(m){
 const old=messages.querySelector(`[data-id="${CSS.escape(m.id)}"]`);if(!old)return;
 old.remove();addMessage(m);
}
function notifyMessage(m){
 if(document.hidden&&"Notification"in window&&Notification.permission==="granted"){
  const n=new Notification("Orbit · "+m.from.username,{body:m.text||"Отправлен файл",icon:"/icon.png"});n.onclick=()=>window.focus();
 }
}
$("generalBtn").onclick=()=>openChat("room:general",null);
$("messageForm").onsubmit=async e=>{
 e.preventDefault();if(!socket?.connected){alert("Нет соединения с сервером. Обнови страницу и попробуй снова.");return;}
 const text=$("messageInput").value.trim();const file=$("fileInput").files[0];
 if(!text&&!file)return;
 try{
  let uploaded=null;
  if(file){const form=new FormData();form.append("file",file);const data=await api("/api/upload",{method:"POST",body:form});uploaded=data.file;}
  const safeText=activeContact?await encryptText(text,activeContact):text;
  await new Promise((resolve,reject)=>socket.emit("send-message",{chatId:activeChat,text:safeText,file:uploaded},result=>result?.error?reject(new Error(result.error)):resolve()));
  $("messageInput").value="";$("messageInput").style.height="auto";$("fileInput").value="";$("fileInput").parentElement.title="Прикрепить файл";$("fileInput").parentElement.classList.remove("has-file");socket.emit("typing",{chatId:activeChat,isTyping:false});
 }catch(err){alert(err.message);}
};
$("fileInput").onchange=()=>{const f=$("fileInput").files[0];$("fileInput").parentElement.title=f?`Прикреплён файл: ${f.name}`:"Прикрепить файл";$("fileInput").parentElement.classList.toggle("has-file",!!f);};
$("messageInput").oninput=e=>{e.target.style.height="auto";e.target.style.height=Math.min(e.target.scrollHeight,130)+"px";socket.emit("typing",{chatId:activeChat,isTyping:true});clearTimeout(typingTimer);typingTimer=setTimeout(()=>socket.emit("typing",{chatId:activeChat,isTyping:false}),900);};
$("messageInput").onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("messageForm").requestSubmit();}};
$("addContactBtn").onclick=()=>{$("contactModal").classList.remove("hidden");$("contactUsername").focus();};
$("closeContact").onclick=()=>$("contactModal").classList.add("hidden");
$("contactForm").onsubmit=async e=>{
 e.preventDefault();$("contactError").textContent="";
 try{const data=await api("/api/contacts",{method:"POST",body:JSON.stringify({username:$("contactUsername").value})});
  if(!contacts.some(c=>c.id===data.contact.id))contacts.push(data.contact);$("contactUsername").value="";$("contactModal").classList.add("hidden");renderContacts();openChat(dmId(me.id,data.contact.id),data.contact);
 }catch(err){$("contactError").textContent=err.message;}
};
$("logoutBtn").onclick=async()=>{if(!confirm("Выйти из аккаунта на этом устройстве?"))return;await api("/api/logout",{method:"POST"});if(socket)socket.disconnect();me=null;contacts=[];messages.innerHTML="";$("messageInput").disabled=true;$("sendBtn").disabled=true;$("myName").textContent="Не выполнен вход";showAuth();};
if("Notification"in window&&Notification.permission==="default"){
 // Запрос разрешения выполняется по отдельному действию пользователя ниже, без всплывающего запроса при загрузке.
}
$("myStatus").onclick=async()=>{if("Notification"in window&&Notification.permission==="default")await Notification.requestPermission();};
function openSettings(){$("settingsModal").classList.remove("hidden");}
$("settingsBtn").onclick=openSettings;$("settingsBtnMobile").onclick=openSettings;$("closeSettings").onclick=()=>$("settingsModal").classList.add("hidden");
$("settingsForm").onsubmit=e=>{e.preventDefault();const s={theme:$("theme").value,accent:$("accent").value,fontSize:Number($("fontSize").value),density:$("density").value,rounded:$("rounded").checked};localStorage.setItem("orbit-settings",JSON.stringify(s));applySettings(s);$("settingsModal").classList.add("hidden");};
$("resetSettings").onclick=()=>{localStorage.removeItem("orbit-settings");applySettings({});};
// Avatar upload (stored on the Orbit server)
$("avatarBtn").onclick=()=>$("avatarInput").click();
$("avatarInput").onchange=async()=>{const f=$("avatarInput").files[0];if(!f)return;if(f.size>5*1024*1024){alert("Аватарка должна быть меньше 5 МБ.");return;}try{const fd=new FormData();fd.append("file",f);const up=await api("/api/upload",{method:"POST",body:fd});const out=await api("/api/avatar",{method:"PATCH",body:JSON.stringify({avatar:up.file.url})});me=out.user;setAvatar($("avatarBtn"),me);}catch(e){alert(e.message);}};
// One-to-one voice calls. WebRTC media is protected by DTLS-SRTP; signaling passes through the Orbit server.
const rtcConfig={iceServers:[{urls:"stun:stun.l.google.com:19302"}]};
function showCall(title,status,showAccept=false){$("callTitle").textContent=title;$("callStatus").textContent=status;$("acceptCallBtn").classList.toggle("hidden",!showAccept);$("callModal").classList.remove("hidden");}
async function createPeer(targetId){
 peer=new RTCPeerConnection(rtcConfig);localStream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});localStream.getTracks().forEach(t=>peer.addTrack(t,localStream));
 peer.ontrack=e=>{$("remoteAudio").srcObject=e.streams[0];};
 peer.onicecandidate=e=>{if(e.candidate)socket.emit("ice-candidate",{to:targetId,candidate:e.candidate});};
 peer.onconnectionstatechange=()=>{if(peer&&["failed","disconnected","closed"].includes(peer.connectionState))endCall(false);};
}
async function flushIce(){const q=pendingIce.splice(0);for(const c of q){try{await peer?.addIceCandidate(c);}catch(e){console.warn(e);}}}
async function endCall(notify=true){pendingIce=[];if(notify&&activeContact)socket?.emit("call-end",{to:activeContact.id});if(peer){peer.close();peer=null;}if(localStream){localStream.getTracks().forEach(t=>t.stop());localStream=null;}$("remoteAudio").srcObject=null;$("callModal").classList.add("hidden");incomingCall=null;}
$("callBtn").onclick=async()=>{if(!activeContact)return;try{await createPeer(activeContact.id);const offer=await peer.createOffer();await peer.setLocalDescription(offer);socket.emit("call-offer",{to:activeContact.id,offer});showCall("Звонок: "+activeContact.username,"Ожидаем ответа…");}catch(e){alert("Не удалось начать звонок: "+e.message);await endCall(false);}};
$("acceptCallBtn").onclick=async()=>{if(!incomingCall)return;try{await createPeer(incomingCall.from);await peer.setRemoteDescription(incomingCall.offer);await flushIce();const answer=await peer.createAnswer();await peer.setLocalDescription(answer);socket.emit("call-answer",{to:incomingCall.from,answer});$("callStatus").textContent="Звонок активен";$("acceptCallBtn").classList.add("hidden");}catch(e){alert("Не удалось принять звонок: "+e.message);await endCall(false);}};
$("endCallBtn").onclick=()=>endCall(true);
async function boot(){
 try{const data=await api("/api/me");contacts=data.contacts;await initialize(data.user);}
 catch{showAuth();}
}
boot();
