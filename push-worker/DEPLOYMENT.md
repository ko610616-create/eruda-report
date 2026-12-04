# 전체 학부모 공지

이 브랜치의 firestore.rules는 2026년 12월 3일 콘솔에서 열람한 운영 규칙에 푸시 권한을 추가한 배포본입니다. 기존 보호자·가족·지도진 규칙을 보존합니다. 별도 Cloud Functions나 결제 연결은 필요하지 않습니다.

## 도장 PC 준비

1. Node 20 이상에서 push-worker 폴더의 `npm ci --omit=dev`를 실행합니다. GOOGLE_APPLICATION_CREDENTIALS에는 PC 보안 폴더의 서비스 계정 파일 경로를, ERUDA_OWNER_UID에는 Firebase Authentication에서 기존 큰사범님 계정의 UID를 지정합니다. ERUDA_PUSH_STATE_DIR은 기존 PC 발송기의 상태 폴더입니다.
2. 배포 직전에 `node prepare-rules.mjs 새폴더`를 실행합니다. 현재 게시본을 받아 before.rules와 병합된 firestore.rules, firebase.json을 만듭니다. 보안 규칙 읽기 권한이 없는 PC에서는 콘솔에서 복사한 현행 규칙 파일을 두 번째 인수로 지정합니다. 광범위한 허용이 발견되면 생성을 중단합니다. 생성한 전체 파일로 에뮬레이터 테스트 후 운영 적용 시 해당 폴더에서 `firebase deploy --only firestore:rules --project eruda-report`를 사용합니다.
3. Firebase Console의 Cloud Messaging 웹 푸시 인증서에서 해당 프로젝트의 공개 키를 확인합니다. `node preflight.mjs --configure-test 공개VAPID키`는 최초 설정 시 테스트 발송만 엽니다. pushConfig/web에는 공개 키·큰사범님 UID·활성 상태·기존 요청 판별용 최초 설정 시각만 들어갑니다. 사이트는 이 값을 서버에서 읽습니다. 기존 설정이 있으면 broadcastsEnabled를 확인합니다.

## 테스트 기기 한 대

브랜치 버전을 HTTPS에서 열고 테스트 학부모가 본인 휴대폰에서 로그인해 알림을 허용합니다. 도장 PC의 저장소 밖에 JSON 배열로 허용 목록을 저장하고 ERUDA_PUSH_TEST_ALLOWLIST에 파일 경로를 지정합니다. 각 항목에는 사전 지정한 uid, 등록 문서의 deviceId, 해당 토큰 원문의 UTF-8 SHA-256 소문자 16진수 tokenSha256이 필요합니다. 토큰이나 개인 키를 Git에 넣지 않습니다.

큰사범님은 `?broadcast-test=1#admin`의 알림 화면에서 직접 작성과 기본 문구 수정 두 건을 따로 확인하고 등록합니다. 테스트 내역의 각 요청 ID로 PC에서 `node test-send.mjs 요청ID`를 실행합니다. 다른 요청 ID나 기기로 자동 대체하지 않습니다. 한 건은 앱을 연 상태, 한 건은 백그라운드에서 미리보기와 제목·본문을 대조합니다. 같은 ID를 재실행해 추가 알림이 없는지 확인합니다.

## 운영 및 집계

실기기 확인 뒤 운영용 사이트에 변경을 통합하고 pushConfig/web의 broadcastsEnabled를 true로 설정합니다. 이전 발송기를 종료한 뒤 기존 상태 폴더로 `node sender.mjs`를 실행합니다. PC가 꺼진 동안 새 요청은 대기합니다. 초기 전환 시각보다 24시간 이상 오래된 공지는 일괄 재발송하지 않습니다. 내역이 없던 과거 요청의 통계는 미기록으로 표시합니다.

대상은 처리 시작 시 승인 및 자녀 연결 기준을 충족한 계정입니다. 유효한 토큰이 없어도 대상에 포함하며 계정당 최근 기기 한 대를 사용합니다. 보내기 직전에 권한을 다시 확인합니다. FCM 응답이 불확실하거나 예약 직후 발송기가 중단되면 재발송하지 않습니다. 10분이 지난 미완료 예약은 다음 조회에서 FCM 결과 불명으로 집계합니다. 휴대폰 표시 여부는 별도 현장 대조가 필요합니다.

## 로컬 검증

push-worker에서 `npm ci`를 실행합니다. 루프백 Firestore 에뮬레이터를 시작한 뒤 FIRESTORE_EMULATOR_HOST를 그 주소로 설정하고 `npm test`를 실행합니다. 실제 발송 서비스는 모의 구현을 사용합니다. ERUDA_RULES_FILE로 검증할 전체 규칙 파일을 지정할 수 있습니다.
