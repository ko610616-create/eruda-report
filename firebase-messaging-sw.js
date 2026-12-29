importScripts('./push-worker/notification.js');
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL('./'+ErudaPush.targetHash(event.notification.data),self.registration.scope);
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
  const data=payload.data||{}, notice=ErudaPush.notification(data);
  if(!notice)return;
  const kind=data.kind||'parent';
  return self.registration.showNotification(notice.title,{
    body:notice.body,icon:'./icon-192.png',badge:'./badge-tri.png',
    tag:data.eventId&&['broadcast','parent-reply','staff','signup'].includes(kind)?'eruda-'+kind+'-'+data.eventId+(data.confirm?'-'+data.confirm:''):'eruda-'+kind,data:{kind,eventId:data.eventId||''}
  });
});
