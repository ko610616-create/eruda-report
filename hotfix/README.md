# 지도진 공지 저장 권한 핫픽스 (2026-12-04)
운영 화면 permission-denied. main 3e52eaa8의 작성 payload는 owner:<uid> 또는 staff-note:<uid>이며 type 기타, name writer, date YYYY-MM-DD, memo 최대 200, createdAt ISO string, checked false. free-push-notifications의 firestore.rules blob 285b15af3face449355797778f013ac7f9bd7deb에는 학부모 create만 존재.
운영 Firebase 원문은 아직 조회하지 못했다. 이 브랜치에는 최소 추가 규칙 조각만 저장한다. 이 파일 전체를 운영 Rules에 붙여넣거나 free-push-notifications 전체 규칙으로 교체하지 말 것.
1. Firebase Console에서 현재 운영 Firestore Rules 원문 및 기존 release 백업. isOwner/isStaff 정의 및 notices 블록, 다른 match의 중복 허용을 직접 대조. 기존 규칙의 함수/스키마가 다르면 최소 수정안을 맞춰 검토.
2. 기존 match /notices/{id} 내부에 staff-notice-create.rules.txt의 allow create 문장 하나만 추가. 기존 부모 create, read, update, delete와 다른 collection, 기존 push 설정 그대로 유지. 모든 로그인 허용 등 권한 완화 금지.
3. Rules Emulator 또는 권한 시뮬레이터/격리 시험: owner 자신의 owner:UID 허용, approved+noticeWrite staff 자신의 staff-note:UID 허용, 기존 학부모 정상 공지 허용. 일반 staff(권한 없음), 미승인 staff, 학부모의 내부 공지 작성/조회, 비로그인, 타인 UID/owner 위조, extra field, 201자 memo, checked true 거부. 기존 학부모 자녀 격리 및 기존 읽음 처리 회귀 확인. 이름 alias 포함. 실사용 계정 이름 20자 제한 및 실제 규칙 호환성 확인. 
4. 검증 후 사용자 승인 범위 내 notices create만 게시. 실제 승인된 큰사범님/상담실장 계정으로 테스트 공지 1건 저장, 서버 재조회 및 별도 승인 지도진 화면 수신과 읽음 체크 확인, 테스트 공지만 정리. 기존 원생 데이터/공지 삭제 금지. 실패 시 이전 Rules release 복원. 
5. 실제 운영 배포 및 실기기 테스트 미완료. 새 전체 푸시 기능, 요금제, Firebase 데이터 구조, main index 변경 금지. 
