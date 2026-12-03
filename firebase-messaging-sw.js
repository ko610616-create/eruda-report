// No personal information is included in the notification payload.
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL(event.notification.data?.kind==='staff'?'./#admin':'./',self.registration.scope);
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
  const kind=payload.data?.kind==='staff'?'staff':'parent';
  return self.registration.showNotification('경희대 이루다 태권도',{body:kind==='staff'?'새 전달사항이 있어요. 알림함을 확인해 주세요.':'새 성장 리포트가 등록되었어요.',icon:'./icon-192.png',tag:'eruda-'+kind,data:{kind}});
});
