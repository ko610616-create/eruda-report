# 원본 사진 전환 — 운영 배포 보류
원본 JPG/PNG/WEBP (20 MiB 이하) 파일을 재인코딩 없이 Firebase Storage에 저장하고, Firestore에는 기존 크기의 썸네일과 원본 참조만 저장하는 개발 브랜치입니다.
## 배포 전 필수
1. Firebase Console에서 현재 요금제 및 Storage 버킷 생성 상태 확인. Blaze 요금제 필요. 승인 없이 결제 설정 변경하지 않음.
2. 기존 Firestore/Storage 보안 규칙과 실제 owner UID 확인. Storage에 originals/stories/{storyId}, originals/kids/{sid}/{storyId}, originals/reports/{parentKey}/{storyId} 경로에 대한 최소 권한 규칙 적용. 공용 스토리는 기존 스토리 열람 권한 및 만료 시각과 일치, 개인 사진은 기존 승인/철회/가족 권한 및 정확한 자녀 또는 레거시 리포트 키와 일치. 관리자만 쓰기. 무인증/다른 자녀 접근 차단. 공개 토큰 URL 사용 금지.
3. 실제 운영 도메인에 인증된 getBlob 다운로드가 작동하도록 버킷 CORS 검증.
4. 원생 이름/번호 변경, 가족 승인/취소, legacy → kids 이전 시 원본 경로 동기화 및 접근 취소 검증. 기존 사진은 압축본만 존재하므로 복원 불가.
5. 개인 리포트 삭제 및 원생 삭제 시 원본 정리, 스토리 24시간 만료 및 삭제, 실패/중단 업로드의 orphan 정리 설계·검증. 현재 브랜치는 스토리 삭제/일부 사진 교체 정리만 구현.
6. 실제 관리자/실험용 보호자 계정으로 원본 바이트 SHA-256 비교, 권한 오류, 다운로드, 재시도, 모바일 HEIC 안내, 크기 제한 및 비용 테스트. 원본 EXIF(위치 등) 포함 가능성을 운영자에게 고지.
7. 위 항목 검증 완료 후 main 병합. 현재 main과 운영 사이트는 변경하지 않음.
공식 참고: https://firebase.google.com/docs/storage/web/download-files 및 https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024
