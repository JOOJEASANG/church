// 크리스천 커뮤니티 PWA - Firebase 공용 초기화
// 사용자 앱과 관리자 페이지에서 함께 import 합니다.

import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-app.js';
import { getDatabase } from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-database.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-auth.js';
import { getStorage } from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-storage.js';
import { getAnalytics, isSupported } from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-analytics.js';

const firebaseConfig = {
  apiKey: 'AIzaSyD3a8RXkKaGiq4mFHCUkArLRecifU_-uFQ',
  authDomain: 'church-399cb.firebaseapp.com',
  databaseURL: 'https://church-399cb-default-rtdb.firebaseio.com',
  projectId: 'church-399cb',
  storageBucket: 'church-399cb.firebasestorage.app',
  messagingSenderId: '285920062728',
  appId: '1:285920062728:web:534fd5cd1824c3658f90bd',
  measurementId: 'G-4G2T868KSX'
};

export const app = initializeApp(firebaseConfig);
export const db = getDatabase(app);
export const auth = getAuth(app);
export const storage = getStorage(app);

isSupported()
  .then((supported) => { if (supported) getAnalytics(app); })
  .catch(() => {});

const isAdminPage = location.pathname === '/admin' || location.pathname.startsWith('/admin/');
const isEscapePage = location.pathname === '/escape' || location.pathname.startsWith('/escape/');
const isGroupPage = location.pathname === '/group' || location.pathname.startsWith('/group/');

function loadModule(path, label) {
  import(path).catch((error) => console.warn(`[${label}] 로드 실패:`, error?.message || error));
}

if (isAdminPage) {
  loadModule('/admin-google-login.js','admin-google-login');
  loadModule('/admin/admin-claims.js','admin-claims');
  loadModule('/admin/member-approval.js','member-approval');
  loadModule('/admin/admin-event-range.js','admin-event-range');
} else if (!isEscapePage && !isGroupPage) {
  // 전국 공용 플랫폼은 기존 단일 교회의 공지·주보·봉사·승인 모듈을 로드하지 않습니다.
  loadModule('/bible-quiz-v2.js','bible-quiz-v2');
}
