// 로그인 오류를 회원이 이해할 수 있는 말로 바꿉니다.
const MESSAGES = {
  'auth/unauthorized-domain': '이 주소의 Google 로그인 설정이 아직 끝나지 않았습니다. 이메일로 로그인하거나 운영자에게 알려주세요.',
  'auth/popup-closed-by-user': 'Google 로그인 창이 닫혔습니다. 다시 시도해주세요.',
  'auth/cancelled-popup-request': 'Google 로그인 창이 이미 열려 있습니다.',
  'auth/account-exists-with-different-credential': '이미 이메일로 가입한 계정입니다. 이메일과 비밀번호로 로그인해주세요.',
  'auth/invalid-credential': '이메일이나 비밀번호가 맞지 않습니다. Google로 가입했다면 Google 로그인을 이용해주세요.',
  'auth/wrong-password': '이메일이나 비밀번호가 맞지 않습니다.',
  'auth/user-not-found': '이메일이나 비밀번호가 맞지 않습니다.',
  'auth/email-already-in-use': '이미 가입한 이메일입니다. 로그인해주세요.',
  'auth/weak-password': '비밀번호를 6자 이상으로 정해주세요.',
  'auth/too-many-requests': '로그인을 여러 번 시도했습니다. 잠시 후 다시 해주세요.',
  'auth/network-request-failed': '인터넷 연결을 확인해주세요.',
  'auth/user-disabled': '이용이 중지된 계정입니다.'
};
export const authMessage = (error) => MESSAGES[error?.code] || '';
/** 카카오톡 같은 앱 안의 브라우저는 Google이 로그인을 막습니다. */
export const inAppBrowser = () => /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|\bLine\//i.test(navigator.userAgent);
export const IN_APP_MESSAGE = '이 앱 안에서는 Google 로그인을 할 수 없습니다. 메뉴에서 "다른 브라우저로 열기"를 눌러주세요.';
