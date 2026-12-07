# 학부모 알림 접수 시각 및 답장 배포 체크리스트

## 중요: 현행 운영 규칙부터 확인
main에는 현재 게시 중인 전체 Firestore 규칙이 없다. 과거 free-push-notifications 브랜치의 규칙은 오래된 스냅샷이므로 덮어쓰지 않는다. Firebase Admin SDK getFirestoreRuleset() 또는 콘솔에서 현재 운영 규칙을 백업한다. 기존 학부모·지도진 권한과 다른 컬렉션은 변경하지 않는다.

기존 `match /notices/{id}` 내부에 아래 update 조건을 **추가**한다. 기존 create/read/delete 및 checkedBy 업데이트 규칙은 보존하되, 겹치는 allow 조건이 학부모 또는 일반 지도진에게 reply 쓰기를 허용하지 않는지 확인한다. 기존 관리자 포괄 update가 있으면 reply 키 변경을 제외하도록 제한해야 한다. 부모 읽기 조건은 현재 알림의 key와 본인 UID 또는 기존 레거시 계정 이메일의 일치 검사를 그대로 적용한다. 기존 isOwner(), isStaff() 정의 및 실제 상담실장 승인 계정 이름을 확인한다.

```firestore
allow update: if request.auth != null
  && (isOwner() || (isStaff()
    && get(/databases/$(database)/documents/staff/$(request.auth.uid)).data.name in
       ['상담실장님','상담실장','실장님','원장님','원장','김경옥']))
  && resource.data.key is string
  && !resource.data.key.matches('^(owner|staff-note|test):.*')
  && !('reply' in resource.data)
  && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['reply'])
  && request.resource.data.reply is map
  && request.resource.data.reply.keys().hasOnly(['text','authorUid','authorName','createdAt'])
  && request.resource.data.reply.text is string
  && request.resource.data.reply.text.size() > 0
  && request.resource.data.reply.text.size() <= 500
  && request.resource.data.reply.text.matches('(?s).*[^\\s].*')
  && request.resource.data.reply.authorUid == request.auth.uid
  && request.resource.data.reply.authorName == (isOwner() ? '큰사범님' : '상담실장님')
  && request.resource.data.reply.createdAt == request.time;
```

검증할 사항:
- 기존 학부모 알림 생성 규칙에서 reply 필드 포함 요청 거부, 타 학부모 조회 거부, 자기 알림 reply 변경 거부.
- 큰사범님 및 승인된 상담실장님만 최초 답장 저장 성공. 일반 사범 및 미승인 계정 거부.
- 답장 권한자는 다른 알림 정보나 key를 답장 작업과 함께 바꿀 수 없음. 답장 변경·중복 저장 거부. 관리자 기존 알림 삭제 기능은 유지되므로 삭제 시 답장도 사라짐.
- 지도진 공지/테스트 알림 답장 거부. 기존 읽음 체크·공지·푸시·가족 연결 기능 회귀 테스트.
- 과거 createdAt ISO 문자열 접수 시각 표시(KST); 누락 또는 잘못된 값은 '시간 미기록'. 일정 날짜와 접수 시각 구분.
- 학부모 알리기·답장 탭에서 자신이 보낸 알림과 답장 실시간 조회, 로그아웃 및 탭 이동 시 구독 해제. 구형 레거시 및 현재 보호자 계정 모두 테스트. 2명의 부모가 동시에 로그인한 실기기에서 교차 유출 없음 확인.
- 동일 알림에 두 관리자가 동시 답장 시 트랜잭션으로 하나만 성공하는지 확인.
- 500자 제한·공백·HTML 표시 안전성 검증.
- 답장은 알림 건당 1회, 해당 알림 발신 계정에 표시. 새 답장 휴대폰 푸시는 이번 변경에 포함하지 않음.

현행 규칙 백업 및 에뮬레이터 테스트 후 실제 Firestore 규칙을 먼저 배포하고, 브랜치를 main에 통합한 뒤 운영 사이트에서 실제 로그인으로 확인한다. 규칙 검증 없이 UI만 배포하지 않는다.
