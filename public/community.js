import { app, auth } from '/firebase-init.js';
import { authMessage, inAppBrowser, IN_APP_MESSAGE } from '/auth-errors.js';
import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  updateProfile, signOut, sendPasswordResetEmail, GoogleAuthProvider,
  signInWithPopup, signInWithRedirect, getRedirectResult
} from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-auth.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-functions.js';

const callHub=httpsCallable(getFunctions(app,'asia-northeast3'),'communityHub',{timeout:45000});
const deleteMyAccount=httpsCallable(getFunctions(app,'asia-northeast3'),'deleteMyAccount',{timeout:120000});
const state={user:null,profile:null,tab:'home',filter:'전체',posts:[],loading:false,postId:null,comments:[],installEvent:null,signingUp:false};
// 부서 화면에서 로그인하러 온 경우 로그인 창을 열고, 끝나면 돌려보냅니다.
let groupLogin=new URL(location.href).searchParams.get('login')==='1';
const $=(s,p=document)=>p.querySelector(s),$$=(s,p=document)=>[...p.querySelectorAll(s)];
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const uiIcon=n=>'<svg class="icon" aria-hidden="true"><use href="/icons/ui.svg?v=2#'+n+'"/></svg>';
const ib=(n,label)=>uiIcon(n)+'<span class="ib-label">'+label+'</span>';
const cleanError=e=>authMessage(e)||String(e?.message||'요청을 처리하지 못했습니다.').replace(/^FirebaseError:\s*/i,'').replace(/^functions\/[\w-]+:\s*/i,'');
async function api(action,payload={}){const r=await callHub({action,...payload});return r.data||{};}
const labels={기도:'함께 기도해요',감사:'함께 감사해요',도움:'도움이 됐어요',질문:'공감해요'};
function notice(message){const root=$('#toastRoot');root.textContent='';const box=document.createElement('div');box.className='toast';box.textContent=message;root.append(box);clearTimeout(notice.timer);notice.timer=setTimeout(()=>box.remove(),3500);}
let dialogReturnFocus=null;
function closeDialog(){$('#dialogRoot').innerHTML='';document.body.style.overflow='';dialogReturnFocus?.focus?.();dialogReturnFocus=null;}
function dialog(html){if(!$('#dialogRoot').firstElementChild)dialogReturnFocus=document.activeElement;$('#dialogRoot').innerHTML='<div class="dialog-backdrop" id="dialogBackdrop"><section class="dialog" role="dialog" aria-modal="true" aria-label="크리스천 커뮤니티 대화상자"><button class="dialog-close" type="button" aria-label="닫기" data-action="close">×</button>'+html+'</section></div>';document.body.style.overflow='hidden';requestAnimationFrame(()=>$('#dialogRoot .dialog-close')?.focus());}
function requireUser(){if(state.user&&state.profile)return true;authDialog();notice('로그인 후 이용할 수 있습니다.');return false;}
function setTheme(value){if(!['light','dark','system'].includes(value))value='light';document.documentElement.dataset.theme=value;try{localStorage.setItem('theme',value);}catch{}const picker=$('#themeChoice');if(picker)picker.value=value;}
function navigate(tab){if(!['home','community','play','me'].includes(tab))tab='home';state.tab=tab;$$('.tab-panel').forEach(p=>{const active=p.dataset.page===tab;p.classList.toggle('active',active);p.hidden=!active;});$$('.nav-btn').forEach(b=>{const active=b.dataset.nav===tab;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});const u=new URL(location.href);u.searchParams.set('tab',tab);history.replaceState(null,'',u);window.scrollTo(0,0);if(tab==='community')renderFeed();if(tab==='me')renderProfile();}
function age(date){const s=(Date.now()-Number(date||0))/1000;if(s<60)return '방금';if(s<3600)return Math.max(1,Math.floor(s/60))+'분 전';if(s<86400)return Math.floor(s/3600)+'시간 전';return new Date(date).toLocaleDateString('ko-KR');}
const kindStyle={기도:['pray','coral'],감사:['heart','sun'],도움:['help','mint'],질문:['question','sky']};
function card(p){const [icon,color]=kindStyle[p.kind]||['talk','mint'];return '<button type="button" class="post-card" data-open-post="'+esc(p.id)+'"><span class="post-mark t-'+color+'">'+uiIcon(icon)+'</span><span class="post-main"><span class="post-top"><span class="post-kind">'+esc(p.kind)+'</span><span>'+esc(p.nickname)+'</span><span class="post-date">'+esc(age(p.createdAt))+'</span></span><h3>'+esc(p.title)+'</h3><p>'+esc(p.body)+'</p><span class="post-bottom"><span>'+uiIcon('heart')+'<span class="sr-only">공감 </span>'+Number(p.reactions||0)+'</span><span>'+uiIcon('talk')+'<span class="sr-only">댓글 </span>'+Number(p.comments||0)+'</span></span></span></button>';}
function renderSide(){const box=$('#sideAccount');if(!box)return;box.hidden=false;box.innerHTML=state.user&&state.profile?'<div class="side-me"><span class="avatar" aria-hidden="true">'+esc([...state.profile.nickname][0]||'')+'</span><div><b>'+esc(state.profile.nickname)+'</b><small>오늘도 반가워요</small></div></div><button class="primary-btn" type="button" data-action="newPost">글쓰기</button>':'<h2>함께 이야기해요</h2><p>가입하면 글을 읽고, 댓글과 기도로 함께할 수 있어요.</p><button class="primary-btn" type="button" data-action="auth">로그인 · 가입</button>';}
function renderFeed(){
  $$('.filter').forEach(b=>b.classList.toggle('active',b.dataset.filter===state.filter));
  const items=state.posts.filter(p=>state.filter==='전체'||p.kind===state.filter);
  $('#communityFeed').innerHTML=state.user?(items.length?items.map(card).join(''):'<div class="empty-state">아직 해당 주제의 나눔이 없습니다. 첫 이야기를 들려주세요.</div>'):'<div class="empty-state">회원으로 로그인하면 다른 성도들의 글을 읽고 함께 참여할 수 있습니다.</div>';
  $('#homeFeed').innerHTML=state.user?(state.posts.length?state.posts.slice(0,8).map(card).join(''):'<div class="empty-state">첫 번째 나눔을 기다리고 있습니다.</div>'):'<div class="empty-state">로그인하면 새 나눔을 확인할 수 있습니다.</div>';
}
async function refresh(){const uid=state.user?.uid;if(!uid||!state.profile){state.posts=[];renderFeed();return;}try{const r=await api('list');if(auth.currentUser?.uid!==uid)return;state.posts=r.items||[];renderFeed();}catch(e){if(auth.currentUser?.uid===uid)notice(cleanError(e));}}
function renderProfile(){const box=$('#accountPanel');const actions=$('#accountActions');if(!state.user||!state.profile){box.innerHTML='<div class="empty-state">로그인하면 내 닉네임과 활동을 관리할 수 있습니다.</div>';actions.innerHTML='<button class="primary-btn" type="button" data-action="auth">로그인 · 가입하기</button>';return;}
box.innerHTML='<h2>'+esc(state.profile.nickname)+'</h2><p>공용 나눔에서는 닉네임만 표시됩니다. 이메일 주소는 다른 사용자에게 공개하지 않습니다.</p><div class="field-row"><input id="nicknameInput" class="input" aria-label="수정할 닉네임" maxlength="20" value="'+esc(state.profile.nickname)+'"><button class="primary-btn" data-action="saveNickname" type="button">변경</button></div><p class="helper-note">실명·전화번호·교회명 공개는 필수가 아닙니다.</p>';
actions.innerHTML=(state.profile.moderator?'<a class="outline-btn ib" href="/manage/" title="운영 관리">'+ib('shield','운영 관리')+'</a>':'')+'<button class="outline-btn ib" type="button" data-action="logout" title="로그아웃">'+ib('logout','로그아웃')+'</button><button class="danger-btn" type="button" data-action="deleteAccount">회원 탈퇴</button>';
}
function updateAuthState(){const manage=$('#manageLink');if(manage)manage.hidden=!state.profile?.moderator;$('#signedInBadge').hidden=!state.user||!state.profile;$('#signedInBadge').textContent=state.profile?.nickname||'';const authBtn=$('#authAction'),authLabel=state.user&&state.profile?'내 정보':'로그인 · 가입';(authBtn.querySelector('.ib-label')||authBtn).textContent=authLabel;authBtn.title=authLabel;authBtn.querySelector('use')?.setAttribute('href','/icons/ui.svg?v=2#'+(state.user&&state.profile?'user':'login'));renderProfile();renderSide();renderFeed();}
function authDialog(mode='login'){
  const login=mode==='login';
  dialog('<h2>크리스천 커뮤니티</h2><p>어느 교회에 다니든 함께할 수 있어요. 교회 직분·전화번호는 필요하지 않습니다.</p>'+
  '<div class="auth-tabs"><button type="button" class="'+(login?'active':'')+'" data-auth-mode="login">로그인</button><button type="button" class="'+(!login?'active':'')+'" data-auth-mode="register">회원가입</button></div>'+
  '<form class="dialog-form" id="authForm"><input type="hidden" name="mode" value="'+mode+'">'+(!login?'<label class="field"><span>표시할 이름 (다른 회원에게 공개되지 않음)</span><input class="input" name="name" autocomplete="name" minlength="2" maxlength="40" required></label><label class="field"><span>공개 닉네임</span><input class="input" name="nickname" minlength="2" maxlength="20" placeholder="예: 말씀산책" required></label>':'')+
  '<label class="field"><span>이메일</span><input class="input" type="email" name="email" autocomplete="email" required></label><label class="field"><span>비밀번호</span><input class="input" type="password" name="password" minlength="6" autocomplete="'+(login?'current-password':'new-password')+'" required></label>'+
  (login?'':'<label class="checkbox-line"><input type="checkbox" name="agree" required><span><a href="/community-policy.html" target="_blank" rel="noopener" style="text-decoration:underline">이용 안내 및 개인정보 처리 안내</a>를 읽었고, 만 14세 이상이며, 회원가입과 활동 정보 저장에 동의합니다.</span></label>')+
  '<button class="primary-btn" type="submit">'+(login?'로그인':'가입하고 시작하기')+'</button></form>'+
  (login?'<button class="text-btn" data-action="resetPassword" type="button">비밀번호 찾기</button>':'')+
  '<div class="divider-label">또는</div>'+(login?'':'<label class="checkbox-line"><input type="checkbox" id="googleConsent"><span>만 14세 이상이며, 이용 안내 및 개인정보 처리 내용을 확인했습니다. <a href="/community-policy.html" target="_blank" rel="noopener" style="text-decoration:underline">자세히 보기</a></span></label>')+'<button class="google-btn" type="button" data-action="google">Google 계정으로 계속하기</button>');
}
async function signup(form){state.signingUp=true;try{await registerAccount(form);}finally{state.signingUp=false;}afterLogin();}
// 방금 로그인한 경우에만 이동합니다. 이미 로그인한 운영자가 홈을 볼 때는 그대로 둡니다.
const markLogin=on=>{if(on)sessionStorage.setItem('cc-just-login','1');else sessionStorage.removeItem('cc-just-login');};
function afterLogin(){
  if(!state.profile||state.signingUp)return;
  const justLoggedIn=sessionStorage.getItem('cc-just-login')==='1';markLogin(false);
  if(groupLogin){groupLogin=false;location.replace('/group/');}
  else if(justLoggedIn&&state.profile.moderator)location.replace('/manage/');
}
async function registerAccount(form){
  const name=form.elements.name.value.trim(),nickname=form.elements.nickname.value.trim(),email=form.elements.email.value.trim(),password=form.elements.password.value;
  if(!form.elements.agree.checked)throw Error('이용 안내 및 개인정보 처리 안내에 동의해주세요.');
  sessionStorage.setItem('cc-consented','1');
  const credential=await createUserWithEmailAndPassword(auth,email,password);
  await updateProfile(credential.user,{displayName:name});
  await api('profile',{agreed:true});
  await api('setNickname',{nickname});
  closeDialog();
  notice('가입을 환영합니다. 이제 나눔과 게임을 이용할 수 있습니다.');
  await initializeUser(credential.user,true);
}
async function login(form){markLogin(true);try{await signInWithEmailAndPassword(auth,form.elements.email.value.trim(),form.elements.password.value);}catch(e){markLogin(false);throw e;}closeDialog();}
async function googleSignIn(){
  if(inAppBrowser()){notice(IN_APP_MESSAGE);return;}
  // 로그인 탭에는 동의란이 없습니다. 처음 온 계정이면 로그인 뒤에 동의를 받습니다.
  const consent=$('#googleConsent');
  if(consent&&!consent.checked){notice('이용 안내와 개인정보 처리 내용을 먼저 확인해주세요.');return;}
  if(consent)sessionStorage.setItem('cc-consented','1');
  markLogin(true);
  const provider=new GoogleAuthProvider();
  try{await signInWithPopup(auth,provider);closeDialog();}
  catch(e){if(['auth/popup-blocked','auth/operation-not-supported-in-this-environment'].includes(e.code)){await signInWithRedirect(auth,provider);}else{markLogin(false);throw e;}}
}
async function initializeUser(user,skipRefresh=false){
  state.user=user;
  if(!user){state.profile=null;updateAuthState();return;}
  try{
    const profile=await api('profile',{agreed:sessionStorage.getItem('cc-consented')==='1'});
    if(auth.currentUser?.uid!==user.uid)return;
    state.profile=profile;
    updateAuthState();afterLogin();if(!skipRefresh)await refresh();
  }catch(e){
    if(auth.currentUser?.uid!==user.uid)return;
    state.profile=null;updateAuthState();
    if(e.code==='functions/failed-precondition'){consentDialog();}
    else notice(cleanError(e));
  }
}
function consentDialog(){dialog('<h2>계속 이용하기</h2><p>크리스천 커뮤니티는 교회 승인 없이 참여할 수 있습니다. 이용 안내와 개인정보 처리 내용을 확인해주세요.</p><label class="checkbox-line"><input type="checkbox" id="lateConsent"><span><a href="/community-policy.html" target="_blank" rel="noopener" style="text-decoration:underline">이용 안내 및 개인정보 처리 안내</a>에 동의하며, 만 14세 이상입니다.</span></label><div class="inline" style="margin-top:17px"><button class="primary-btn" type="button" data-action="consentConfirm">동의하고 시작</button><button class="outline-btn" type="button" data-action="logout">취소하고 로그아웃</button></div>');}
function compose(kind='기도'){
  if(!requireUser())return;
  dialog('<h2>나눔 작성하기</h2><p>이 글은 크리스천 커뮤니티의 로그인 회원에게 공개됩니다. 실제 연락처, 주소, 타인의 사진과 개인정보는 작성하지 마세요.</p>'+
    '<form class="dialog-form" id="composeForm"><label class="field"><span>나눔 종류</span><select name="kind" id="postKind">'+['기도','감사','도움','질문'].map(k=>'<option value="'+k+'" '+(kind===k?'selected':'')+'>'+k+'</option>').join('')+'</select></label>'+
    '<label class="field"><span>제목</span><input class="input" name="title" maxlength="70" minlength="2" placeholder="어떤 이야기를 나누고 싶나요?" required></label>'+
    '<label class="field"><span>내용 (10~1600자)</span><textarea name="body" minlength="10" maxlength="1600" required placeholder="기도 요청, 감사한 일, 도움이 필요한 내용 또는 질문을 적어주세요."></textarea></label>'+
    '<label class="checkbox-line"><input type="checkbox" name="publicCheck" required><span>작성한 내용을 로그인한 다른 회원들이 읽고 답글을 달 수 있다는 것을 확인했습니다.</span></label>'+
    '<button class="primary-btn" type="submit">나눔 등록하기</button></form>');
}
function renderComments(){
  const el=$('#commentsArea');if(!el)return;
  el.innerHTML=state.comments.length?state.comments.map(c=>'<div class="comment-item"><div class="meta"><b>'+esc(c.nickname)+'</b><span>'+esc(age(c.createdAt))+'</span>'+(c.mine?'<button type="button" class="text-btn ib" title="댓글 삭제" data-action="deleteComment" data-comment="'+esc(c.id)+'">'+ib('trash','삭제')+'</button>':'')+'</div><p>'+esc(c.body)+'</p></div>').join(''):'<p class="helper-note">아직 댓글이 없습니다. 첫 응원이나 경험을 남겨주세요.</p>';
}
async function openPost(id){
  if(!requireUser())return;
  const post=state.posts.find(p=>p.id===id);
  if(!post)return;
  state.postId=id;
  dialog('<span class="post-kind">'+esc(post.kind)+(post.reported?' · 검토 중':'')+'</span><h2>'+esc(post.title)+'</h2><p class="helper-note">'+esc(post.nickname)+' · '+esc(age(post.createdAt))+'</p><p class="post-body-full">'+esc(post.body)+'</p>'+
  '<div class="inline-actions"><button class="ib" type="button" data-action="react" title="'+esc(labels[post.kind]||'공감해요')+'">'+ib('heart',esc(labels[post.kind]||'공감해요'))+'<b>'+Number(post.reactions||0)+'</b></button>'+
  (post.mine?'<button class="ib" type="button" data-action="deletePost" title="내 글 삭제">'+ib('trash','내 글 삭제')+'</button>':'<button class="ib" type="button" data-action="reportPost" title="신고하기">'+ib('flag','신고하기')+'</button>')+
  (state.profile?.moderator?'<button class="ib" type="button" data-action="moderatePost" title="'+(post.reported?'게시물 복구':'게시물 숨기기')+'">'+(post.reported?ib('eye','게시물 복구'):ib('eye-off','게시물 숨기기'))+'</button>':'')+'</div><hr style="border:0;border-top:1px solid var(--line)"><h3>댓글</h3><div id="commentsArea"><p>댓글을 불러오는 중입니다...</p></div>'+
  '<form class="dialog-form" id="commentForm"><label class="field"><span>댓글 · 조언 · 기도와 격려</span><textarea name="body" maxlength="400" minlength="2" placeholder="연락처 대신 공개 댓글로 소통해주세요." required></textarea></label><button class="primary-btn" type="submit">댓글 남기기</button></form>');
  await refreshComments();
}
async function refreshComments(){if(!state.postId)return;try{const r=await api('comments',{id:state.postId});state.comments=r.items||[];renderComments();}catch(e){notice(cleanError(e));}}
async function reportDialog(){if(!state.postId)return;dialog('<h2>게시물 신고</h2><p>스팸, 개인정보 노출, 부적절한 글을 알려주세요. 다수 신고된 글은 자동으로 검토 상태로 전환됩니다.</p><form id="reportForm" class="dialog-form"><label class="field"><span>신고 사유</span><select name="reason">'+['스팸·광고','부적절한 표현','개인정보 노출','기타'].map(x=>'<option>'+esc(x)+'</option>').join('')+'</select></label><button class="primary-btn" type="submit">신고하기</button></form>');}
async function doDeleteAccount(){
  if(!requireUser())return;
  if(!confirm('계정과 작성한 공개 나눔 및 게임 데이터가 영구적으로 삭제됩니다. 탈퇴하시겠습니까?'))return;
  const confirmText=prompt('회원 탈퇴를 확인하려면 "삭제"라고 입력하세요.');
  if(confirmText!=='삭제')return;
  const result=await deleteMyAccount({confirmation:'삭제'});
  if(result.data?.ok){await signOut(auth);closeDialog();notice('탈퇴가 완료되었습니다.');}
}
function appInstallTip(){dialog('<h2>크리스천 커뮤니티 앱 설치</h2><p>안드로이드 Chrome에서는 브라우저 메뉴의 <strong>홈 화면에 추가</strong> 또는 <strong>앱 설치</strong>를 선택하세요.</p><p>iPhone Safari에서는 공유 메뉴의 <strong>홈 화면에 추가</strong>를 선택하면 됩니다.</p><button type="button" class="primary-btn" data-action="close">확인</button>');}
document.addEventListener('click',async ev=>{
  const t=ev.target.closest('button,a');if(!t)return;
  if(t.matches('[data-nav]')){ev.preventDefault();navigate(t.dataset.nav);return;}
  if(t.matches('[data-kind-nav]')){state.filter=t.dataset.kindNav;navigate('community');return;}
  if(t.matches('[data-filter]')){state.filter=t.dataset.filter;renderFeed();return;}
  if(t.matches('[data-open-post]')){await openPost(t.dataset.openPost);return;}
  if(t.matches('[data-auth-mode]')){authDialog(t.dataset.authMode);return;}
  const action=t.dataset.action;if(!action)return;
  try{
    switch(action){
      case 'close':closeDialog();break;
      case 'auth':authDialog();break;
      case 'newPost':compose('기도');break;
      case 'google':await googleSignIn();break;
      case 'logout':await signOut(auth);closeDialog();notice('로그아웃했습니다.');break;
      case 'consentConfirm':
        if(!$('#lateConsent')?.checked){notice('이용 안내에 먼저 동의해주세요.');break;}
        sessionStorage.setItem('cc-consented','1');
        await initializeUser(auth.currentUser);if(state.profile){closeDialog();await refresh();}break;
      case 'resetPassword':{
        const email=$('#authForm [name=email]')?.value.trim()||prompt('비밀번호 재설정 이메일을 입력해주세요.');
        if(!email)break;await sendPasswordResetEmail(auth,email);notice('비밀번호 재설정 메일을 발송했습니다.');break;}
      case 'saveNickname':{if(!requireUser())break;const nick=$('#nicknameInput')?.value.trim();state.profile={...state.profile,...await api('setNickname',{nickname:nick})};renderProfile();updateAuthState();notice('닉네임이 변경되었습니다.');break;}
      case 'deleteAccount':await doDeleteAccount();break;
      case 'react':{const id=state.postId;if(!id)break;const v=await api('react',{id});notice(v.added?'마음을 전했습니다.':'이미 참여한 게시물입니다.');closeDialog();await refresh();break;}
      case 'deletePost':{if(!state.postId||!confirm('이 게시물을 삭제하시겠습니까?'))break;await api('delete',{id:state.postId});closeDialog();await refresh();notice('삭제했습니다.');break;}
      case 'reportPost':await reportDialog();break;
      case 'moderatePost':{
        const p=state.posts.find(p=>p.id===state.postId);
        if(!p)break;
        await api('moderate',{id:state.postId,hidden:!p.reported});
        closeDialog();await refresh();notice('게시물 검토 상태가 변경되었습니다.');break;
      }
      case 'deleteComment':{if(!state.postId||!confirm('댓글을 삭제하시겠습니까?'))break;await api('deleteComment',{id:state.postId,commentId:t.dataset.comment});await refreshComments();break;}
      default:break;
    }
  }catch(e){notice(cleanError(e));}
});
document.addEventListener('submit',async ev=>{
  const form=ev.target;
  if(!['authForm','composeForm','commentForm','reportForm'].includes(form.id))return;
  ev.preventDefault();
  const btn=form.querySelector('button[type=submit]');if(btn)btn.disabled=true;
  try{
    if(form.id==='authForm'){if(form.elements.mode.value==='register')await signup(form);else await login(form);}
    else if(form.id==='composeForm'){
      if(!requireUser())return;
      if(!form.elements.publicCheck.checked)throw Error('공개 안내를 확인해주세요.');
      await api('create',{kind:form.elements.kind.value,title:form.elements.title.value,body:form.elements.body.value});
      closeDialog();state.filter='전체';navigate('community');await refresh();notice('나눔이 등록되었습니다.');
    }
    else if(form.id==='commentForm'){
      await api('comment',{id:state.postId,body:form.elements.body.value});form.reset();await refreshComments();await refresh();notice('댓글이 등록되었습니다.');
    }
    else if(form.id==='reportForm'){
      await api('report',{id:state.postId,reason:form.elements.reason.value});closeDialog();await refresh();notice('신고가 접수되었습니다.');
    }
  }catch(e){notice(cleanError(e));}
  finally{if(btn)btn.disabled=false;}
});
$('#newPostBtn').addEventListener('click',()=>compose(state.filter==='전체'?'기도':state.filter));
$('#authAction').addEventListener('click',()=>state.user&&state.profile?navigate('me'):authDialog());
$('#homeQuizBtn').addEventListener('click',()=>{navigate('play');$('#bqLaunch')?.click();});
$('#installHelpBtn').addEventListener('click',appInstallTip);
$('#themeChoice').addEventListener('change',e=>setTheme(e.target.value));
$('#themeChoice').value=document.documentElement.dataset.theme||'light';
$('#dialogRoot').addEventListener('click',e=>{if(e.target.id==='dialogBackdrop')closeDialog();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#dialogRoot').firstElementChild){e.preventDefault();closeDialog();}});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();state.installEvent=e;$('#installAppBtn').hidden=false;});
window.addEventListener('appinstalled',()=>{$('#installAppBtn').hidden=true;state.installEvent=null;notice('앱이 설치되었습니다.');});
$('#installAppBtn').addEventListener('click',async()=>{
  const prompt=state.installEvent;if(!prompt){appInstallTip();return;}
  prompt.prompt();await prompt.userChoice.catch(()=>null);state.installEvent=null;$('#installAppBtn').hidden=true;
});
if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js',{scope:'/'}).catch(e=>console.warn('Service worker',e)));
getRedirectResult(auth).catch(e=>{markLogin(false);notice(cleanError(e));});
navigate(new URL(location.href).searchParams.get('tab')||'home');
if(new URL(location.href).searchParams.has('login')){
  authDialog('register');
  const next=new URL(location.href);next.searchParams.delete('login');history.replaceState(null,'',next);
}
onAuthStateChanged(auth,user=>{initializeUser(user).catch(e=>notice(cleanError(e)));if(!user&&groupLogin)authDialog();});
