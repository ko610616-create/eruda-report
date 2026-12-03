// No personal information is included in the notification payload.
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL(['staff','signup'].includes(event.notification.data?.kind)?'./#admin':'./',self.registration.scope);
  event.waitUntil((async()=>{const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of clients){if(new URL(client.url).origin===target.origin){await client.navigate(target.href);return client.focus()}}return self.clients.openWindow(target.href)})());
});
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js','https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');
firebase.initializeApp({
  apiKey: "AIzaSyCEhu7K1x0FabJUjtQnvW7csKM0DrIcWmY",
  authDomain: "eruda-report.firebaseapp.com",
  projectId: "eruda-report",
  storageBucket: "eruda-report.firebasestorage.app",
  messagingSenderId: "54830261108",
  appId: "1:54830261108:web:c37512030fe589bbef8221"
});
firebase.messaging().onBackgroundMessage(payload=>{
  const kind=['staff','signup','broadcast'].includes(payload.data?.kind)?payload.data.kind:'parent';
  const messages={"band":"밴드 공지사항을 확인해 주세요.","schedule":"도장 일정 안내를 확인해 주세요.","event":"행사 및 특강 안내를 확인해 주세요.","general":"도장 공지사항을 확인해 주세요."};
  if(kind==='broadcast'&&!Object.hasOwn(messages,payload.data?.preset))return;
  return self.registration.showNotification('경희대 이루다 태권도',{body:kind==='broadcast'?messages[payload.data.preset]:kind==='signup'?'새 학부모 가입 신청이 있어요. 학부모 관리에서 확인해 주세요.':kind==='staff'?'새 전달사항이 있어요. 알림함을 확인해 주세요.':'새 성장 리포트가 등록되었어요.',icon:'./icon-192.png',tag:kind==='broadcast'?'eruda-broadcast-'+String(payload.data.eventId||''): 'eruda-'+kind,data:{kind}});
});
