# 크리스천 커뮤니티 (Christian Community)

> 여러 교회의 크리스천이 함께 기도·감사·질문·생활 도움을 나누고 성경퀴즈와 방탈출을 즐기는 PWA

- **운영 사이트:** https://church-korea.web.app
- **회원용 메뉴:** 홈 · 함께 나눔 · 즐기기 · 내정보
- **커뮤니티 운영자:** https://church-korea.web.app/manage/
- **기존 교회 전용 관리자:** /admin/ (옛 천안남산교회 기능을 안전하게 유지하며, 새 커뮤니티 운영 화면과 구분)

## 운영자 페이지

Firebase Authentication 로그인 후 서버의 `/admins/{uid}` 존재 여부로 운영 권한을 검사합니다. 클라이언트에서 관리자 버튼을 숨기는 것만으로 접근 통제하지 않으며, 서버 Callable에서 모든 작업을 검증합니다.

- 신고·검토 목록(최근 80건)과 최신 게시물(최근 60건) 확인
- 신고 사유 및 건수 확인, 게시물 숨김·복구·영구 삭제
- 동일한 신고 3건을 받은 글은 자동 숨김 처리, 운영자 복구 뒤에는 이후 3건의 새 신고가 있어야 다시 자동 숨김 처리
- 운영자 작업 기록은 서버에 저장하고 일반 회원의 직접 DB 조회는 차단
- 관리자 계정 최초 생성 방법은 아래의 기존 권한 설정 절차 참고

**현재 제외되는 기능:** 전체 회원의 대량 조회·대량 삭제, 자동 계정 정지, 광고/결제 관리. 검토 및 법적 운영 정책 없이 이런 기능을 임의로 활성화하지 않습니다.

## 구형 교회 앱과의 관계

현재 저장소에는 과거 천안남산교회 앱의 코드와 관리자 기능도 함께 보관되어 있습니다. 이 프로젝트는 같은 Firebase 백엔드를 사용하므로 교회 전용 관리자와 공개 커뮤니티 운영자의 권한을 혼동하지 않아야 합니다. 기존 운영 데이터나 기능을 삭제하지 않고 신규 운영 화면을 별도 경로로 제공합니다.

---

## 기존 교회 전용 기능 참고 문서 (레거시)

> 세대가 함께 쓰는 교회 앱 — 말씀, 기도, 나눔

## 주요 기능

- 사용자 앱: 교회 소식, 설교·주보, 기도제목, 재능나눔, 행사·봉사·심방·새가족 신청, 캘린더, 커뮤니티, 푸시 알림
- 관리자 앱(`/admin`): 공지·설교·주보·일정·신청·기도·재능나눔·교회 정보·회원 승인·관리자 관리
- 회원 승인: 신규 가입자는 `pending`으로 등록되며 관리자가 승인한 뒤 쓰기·신청·업로드 기능을 사용할 수 있습니다.
- PWA: 설치, 서비스워커 업데이트, 오프라인 안내, FCM 백그라운드 알림

## 프로젝트 구조

```text
public/
├── index.html
├── app.js
├── firebase-init.js
├── member-status.js
├── sw.js
├── firebase-messaging-sw.js
├── offline.html
└── admin/
    ├── index.html
    ├── admin.js
    ├── admin-claims.js
    └── member-approval.js

functions/
├── index.js
└── package.json

scripts/
├── apply-client-hardening.mjs
└── validate-repo.mjs

database.rules.json
storage.rules
firebase.json
```

## 최초 관리자 등록

최초 관리자 자동 등록은 임의의 첫 로그인 사용자가 관리자 권한을 얻지 못하도록 UID로 제한됩니다.

1. Firebase Console → Authentication에서 관리자 계정을 생성합니다.
2. 생성된 계정의 UID를 확인합니다.
3. Realtime Database 콘솔에서 `/config/security/bootstrapAdminUid`에 해당 UID를 문자열로 등록합니다.
4. 그 계정으로 `/admin`에 로그인하면 `/admins/{uid}`가 최고관리자로 생성됩니다.
5. 최초 등록 후 `bootstrapAdminUid` 값은 삭제할 수 있습니다.
6. 이후 관리자 추가·제거는 최고관리자만 수행할 수 있습니다.

기존 관리자 계정은 로그인 시 Cloud Function을 통해 Storage용 `admin` custom claim을 동기화합니다.

## 회원 승인 운영

1. 신규 가입 계정은 `/users/{uid}/status = pending`으로 생성됩니다.
2. 관리자 페이지의 **회원 승인** 메뉴에서 승인·대기·정지 상태를 변경합니다.
3. 승인 시 `memberApproved` custom claim이 동기화됩니다.
4. 이전 버전에서 생성되어 `status`가 없는 계정은 관리자 페이지의 **미설정 기존 계정 일괄 승인** 기능으로 명시적으로 승인할 수 있습니다.

`교역자에게만 전달` 기도제목은 관리자와 작성자만 읽을 수 있으며, 일반 사용자는 공개 유형만 제한 쿼리로 불러옵니다.

## Cloud Functions

다음 기능이 서버에서 처리됩니다.

- 공지·주보·설교 FCM 푸시 발송 및 만료 토큰 정리
- 관리자·회원 승인 custom claims 동기화
- 좋아요·댓글·기도 참여·신청 인원 집계값 보정
- 게시물·갤러리·주보 DB 삭제 시 연결된 Storage 파일 정리
- 본인 데이터와 Firebase Authentication 계정을 함께 삭제하는 안전한 회원 탈퇴

## 로컬 검증

Node.js 20 이상에서 실행합니다.

```bash
npm run patch:client
npm run check
```

GitHub Actions도 동일한 패치와 검증을 실행합니다. `apply-client-hardening.mjs`는 중복 실행해도 같은 결과가 나오도록 작성되어 있습니다.

## 배포

```bash
npm install -g firebase-tools
firebase login
npm --prefix functions install
npm run patch:client
npm run check
firebase deploy
```

Functions, Realtime Database Rules, Storage Rules, Hosting을 함께 배포해야 회원 승인과 Storage 권한이 일치합니다.

배포 URL: `https://church-korea.web.app` (옛 주소 `https://church-399cb.web.app`은 새 주소로 자동 이동)

## FCM 설정

1. Firebase Console → 프로젝트 설정 → Cloud Messaging → 웹 푸시 인증서에서 VAPID 공개키를 확인합니다.
2. `public/app.js`의 `VAPID_KEY`와 일치하는지 확인합니다.
3. 앱은 `/sw.js` 등록을 FCM에도 재사용하여 PWA 서비스워커와 메시징 서비스워커가 충돌하지 않도록 합니다.

## 데이터 구조

```text
/admins/{uid}                    관리자 화이트리스트
/users/{uid}                     프로필·회원 승인 상태
/announcements/{key}             공지사항
/sermons/current                 이번 주 설교
/sermons/history/{key}           지난 설교
/bulletins/{key}                 주보
/events/{key}                    교회 일정
/rooms/{key}                     재능나눔방
/prayers/{key}                   기도제목
/prayedBy/{prayerKey}/{uid}      기도 참여 중복 방지
/posts/{key}                     커뮤니티 게시물
/postLikes/{postKey}/{uid}       좋아요 중복 방지
/postComments/{postKey}/{key}    댓글
/applications/{key}              각종 신청
/fcmTokens/{uid}/{token}         FCM 토큰
/userNotes/{uid}/{date}          개인 묵상 노트
```

## 보안 운영 주의사항

- Firebase Console 계정과 GitHub 저장소 권한은 최소 인원에게만 부여합니다.
- 관리자 권한을 제거한 사용자는 다시 로그인하거나 토큰을 갱신해야 변경된 권한이 즉시 반영됩니다.
- 보안 규칙만 단독 배포하지 말고 Functions와 Hosting 변경도 함께 배포합니다.
- 운영 전 Firebase Emulator Suite에서 회원 가입·승인·글쓰기·비공개 기도·파일 업로드·탈퇴 흐름을 점검하는 것을 권장합니다.


## 크리스천 커뮤니티 새 설치 주소 (2026-12-21)

- 새 PWA 주소: https://church-korea.web.app
- Firebase 프로젝트는 기존 `church-399cb`를 유지합니다.
- 설치 아이콘 소스: `public/icons/icon.svg`. 배포 Workflow가 Sharp로 180/192/512px PNG 및 마스커블 아이콘을 생성합니다.
- `.firebaserc`의 `hosting.community` 타깃은 `church-korea` 사이트를 가리킵니다.
- `main` 브랜치에 push하면 새 Hosting 사이트와 옛 주소의 이동 페이지를 배포합니다. DB·Storage 규칙과 Functions는 해당 파일이 바뀐 경우에만 배포합니다.
- 옛 주소는 `hosting.legacy` 타깃(`public-legacy/`)이며, 경로·쿼리·해시를 유지한 채 새 주소로 보냅니다. `/__/auth/*`는 Firebase 예약 경로라 그대로 동작합니다.
- 해당 사이트를 처음 사용하는 경우 Firebase Authentication의 승인된 도메인에 `church-korea.web.app`을 추가해야 Google/외부 공급자 로그인 등이 정상적으로 작동합니다.
- 로컬 아이콘 생성: `npm install --no-save --no-package-lock sharp@0.34.5 && node scripts/build-pwa-icons.mjs`.
