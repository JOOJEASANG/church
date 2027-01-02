import { app, auth } from '/firebase-init.js';
import { authMessage, inAppBrowser, IN_APP_MESSAGE } from '/auth-errors.js';
import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  updateProfile, signOut, sendPasswordResetEmail, GoogleAuthProvider,
  signInWithPopup, signInWithRedirect, getRedirectResult
} from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-auth.js';
import { setupDaily } from '/daily.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-functions.js';

const callHub=httpsCallable(getFunctions(app,'asia-northeast3'),'communityHub',{timeout:45000});
const deleteMyAccount=httpsCallable(getFunctions(app,'asia-northeast3'),'deleteMyAccount',{timeout:120000});
const state={user:null,profile:null,tab:'home',filter:'전체',posts:[],popular:[],notices:{items:[],unread:0},feed:{items:null,next:null,q:''},loaded:false,postId:null,comments:[],installEvent:null,signingUp:false};
// 공동체 화면에서 로그인하러 온 경우 로그인 창을 열고, 끝나면 돌려보냅니다.
let groupLogin=new URL(location.href).searchParams.get('login')==='1';
const loginNext=new URL(location.href).searchParams.get('next')==='escape'?'/escape/':'/group/';
const $=(s,p=document)=>p.querySelector(s),$$=(s,p=document)=>[...p.querySelectorAll(s)];
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const uiIcon=n=>'<svg class="icon" aria-hidden="true"><use href="/icons/ui.svg?v=4#'+n+'"/></svg>';
const ib=(n,label)=>uiIcon(n)+'<span class="ib-label">'+label+'</span>';
const cleanError=e=>authMessage(e)||String(e?.message||'요청을 처리하지 못했습니다.').replace(/^FirebaseError:\s*/i,'').replace(/^functions\/[\w-]+:\s*/i,'');
async function api(action,payload={}){const r=await callHub({action,...payload});return r.data||{};}
const OPEN_KINDS=['자유','찬양','자료'],MEMBER_KINDS=['기도','감사','도움','질문'];
const kindNames={자유:'자유 이야기',찬양:'찬양 나눔',자료:'모임 자료',기도:'기도 부탁',감사:'감사 나눔',도움:'서로 도움',질문:'신앙 질문'};
// 공유 링크(/?post=…)로 들어온 글. 로그인이 필요하면 로그인한 뒤에 엽니다.
let linkedPost=new URL(location.href).searchParams.get('post');
function postUrl(id){const u=new URL(location.href);if(id)u.searchParams.set('post',id);else u.searchParams.delete('post');history.replaceState(null,'',u);}
const linkify=text=>esc(text).replace(/https?:\/\/[^\s<]+?(?=(?:&(?:quot|gt|lt|#39);|[.,!?)\]])*(?:\s|$))/g,u=>'<a href="'+u+'" target="_blank" rel="nofollow ugc noopener noreferrer">'+u+'</a>');
const labels={기도:'함께 기도해요',감사:'함께 감사해요',도움:'도움이 됐어요',질문:'공감해요'};
function notice(message){const root=$('#toastRoot');root.textContent='';const box=document.createElement('div');box.className='toast';box.textContent=message;root.append(box);clearTimeout(notice.timer);notice.timer=setTimeout(()=>box.remove(),3500);}
// 로그인 여부를 알기 전에 비회원 목록을 먼저 부르지 않습니다.
let authReady=false;
let dialogReturnFocus=null;
function closeDialog(){if(state.postId){state.postId=null;postUrl(null);}$('#dialogRoot').innerHTML='';document.body.style.overflow='';dialogReturnFocus?.focus?.();dialogReturnFocus=null;}
function dialog(html){if(!$('#dialogRoot').firstElementChild)dialogReturnFocus=document.activeElement;$('#dialogRoot').innerHTML='<div class="dialog-backdrop" id="dialogBackdrop"><section class="dialog" role="dialog" aria-modal="true" aria-label="크리스천 커뮤니티 대화상자"><button class="dialog-close" type="button" aria-label="닫기" data-action="close">×</button>'+html+'</section></div>';document.body.style.overflow='hidden';requestAnimationFrame(()=>$('#dialogRoot .dialog-close')?.focus());}
function requireUser(){if(state.user&&state.profile)return true;if(state.postId)linkedPost=state.postId;authDialog();notice('로그인 후 이용할 수 있습니다.');return false;}
function setTheme(value){if(!['light','dark','system'].includes(value))value='light';document.documentElement.dataset.theme=value;try{localStorage.setItem('theme',value);}catch{}const picker=$('#themeChoice');if(picker)picker.value=value;}
function navigate(tab){if(!['home','community','play','me'].includes(tab))tab='home';state.tab=tab;$$('.tab-panel').forEach(p=>{const active=p.dataset.page===tab;p.classList.toggle('active',active);p.hidden=!active;});$$('.nav-btn').forEach(b=>{const active=b.dataset.nav===tab;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});const u=new URL(location.href);u.searchParams.set('tab',tab);history.replaceState(null,'',u);window.scrollTo(0,0);if(tab==='community'&&authReady)loadFeed();if(tab==='me')renderProfile();}
function age(date){const s=(Date.now()-Number(date||0))/1000;if(s<60)return '방금';if(s<3600)return Math.max(1,Math.floor(s/60))+'분 전';if(s<86400)return Math.floor(s/3600)+'시간 전';return new Date(date).toLocaleDateString('ko-KR');}
const kindStyle={자유:['talk','sky'],찬양:['music','coral'],자료:['folder','sun'],기도:['pray','coral'],감사:['heart','sun'],도움:['help','mint'],질문:['question','sky']};
function card(p){const [icon,color]=kindStyle[p.kind]||['talk','mint'];return '<button type="button" class="post-card" data-open-post="'+esc(p.id)+'"><span class="post-mark t-'+color+'">'+uiIcon(icon)+'</span><span class="post-main"><span class="post-top"><span class="post-kind">'+esc(p.kind)+'</span><span>'+esc(p.nickname)+'</span><span class="post-date">'+esc(age(p.createdAt))+'</span></span><h3>'+esc(p.title)+'</h3><p>'+esc(p.body)+'</p><span class="post-bottom"><span>'+uiIcon('heart')+'<span class="sr-only">공감 </span>'+Number(p.reactions||0)+'</span><span>'+uiIcon('talk')+'<span class="sr-only">댓글 </span>'+Number(p.comments||0)+'</span></span></span></button>';}
function renderSide(){const box=$('#sideAccount');if(!box)return;box.hidden=false;box.innerHTML=state.user&&state.profile?'<div class="side-me"><span class="avatar" aria-hidden="true">'+esc([...state.profile.nickname][0]||'')+'</span><div><b>'+esc(state.profile.nickname)+'</b><small>오늘도 반가워요</small></div></div><button class="primary-btn" type="button" data-action="newPost">글쓰기</button>':'<h2>함께 이야기해요</h2><p>가입하면 글과 댓글을 쓰고, 회원끼리 나누는 이야기도 볼 수 있어요.</p><button class="primary-btn" type="button" data-action="auth">로그인 · 가입</button>';}
const emptyBox=text=>'<div class="empty-state">'+text+'</div>';
function renderFeed(){
  $$('.filter').forEach(b=>{const on=b.dataset.filter===state.filter;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
  const f=state.feed,locked=!state.profile&&MEMBER_KINDS.includes(state.filter)&&!f.q;
  $('#communityFeed').innerHTML=locked?emptyBox('<p>'+esc(kindNames[state.filter])+' 글은 회원만 볼 수 있어요.</p><button class="primary-btn" type="button" data-action="auth">로그인 · 가입</button>'):!f.items?emptyBox('글을 불러오는 중입니다.'):f.items.length?f.items.map(card).join(''):emptyBox(f.q?'찾는 글이 없습니다. 다른 낱말로 찾아보세요.':f.next?'최근 글에는 없습니다. 이전 글을 더 살펴보세요.':'아직 글이 없습니다. 첫 이야기를 들려주세요.');
  $('#moreBtn').hidden=locked||!f.next;
  $('#feedFilters').hidden=Boolean(f.q);
  const status=$('#searchStatus');status.hidden=!f.q;
  if(f.q)status.innerHTML='<span>‘'+esc(f.q)+'’ 검색 결과'+(f.items?' '+f.items.length+(f.items.length>=30?'개 이상':'개'):'')+'<br><small>'+(state.profile?'최근 글 500개에서 찾았어요':'회원 글은 로그인하면 함께 찾아요')+'</small></span><button class="text-btn" type="button" data-action="clearSearch">검색 지우기</button>';
}
function renderHome(){
  $('#homeFeed').innerHTML=!state.loaded?emptyBox('글을 불러오는 중입니다.'):state.posts.length?state.posts.slice(0,8).map(card).join(''):emptyBox('첫 번째 이야기를 기다리고 있습니다.');
  $('#popularBlock').hidden=!state.popular.length;
  $('#popularList').innerHTML=state.popular.map(p=>'<li><button type="button" data-open-post="'+esc(p.id)+'"><span class="popular-title">'+esc(p.title)+'</span><span class="popular-meta">'+esc(p.kind)+' · 공감 '+Number(p.reactions||0)+' · 댓글 '+Number(p.comments||0)+'</span></button></li>').join('');
}
const waitingConsent=()=>Boolean(state.user&&!state.profile);
// 게시판을 바꾸거나 로그인 상태가 달라지면 늦게 온 이전 응답은 버립니다.
let feedTurn=0,homeTurn=0;
async function loadFeed(more=false){
  const f=state.feed,turn=++feedTurn;
  if(!more){f.items=null;f.next=null;}
  if(waitingConsent()){f.items=[];renderFeed();return;}
  renderFeed();
  if(!state.profile&&MEMBER_KINDS.includes(state.filter)&&!f.q)return;
  const btn=$('#moreBtn');btn.disabled=true;
  try{
    const r=f.q?await api('search',{q:f.q}):await api('list',{kind:state.filter==='전체'?'':state.filter,before:more?f.next:''});
    if(turn!==feedTurn)return;
    const old=more?f.items||[]:[],known=new Set(old.map(p=>p.id)),added=(r.items||[]).filter(p=>!known.has(p.id));
    f.items=[...old,...added];f.next=r.next||null;renderFeed();
    if(more&&added.length)$('#communityFeed [data-open-post="'+CSS.escape(added[0].id)+'"]')?.focus({preventScroll:true});
    else if(more)notice(f.next?'이 구간에는 글이 없습니다. 한 번 더 눌러주세요.':'마지막 글까지 모두 봤습니다.');
  }catch(e){if(turn!==feedTurn)return;if(!f.items)f.items=[];renderFeed();notice(cleanError(e));}
  finally{if(turn===feedTurn)btn.disabled=false;}
}
async function loadHome(){
  const turn=++homeTurn;
  if(waitingConsent()){state.posts=[];state.popular=[];state.loaded=true;renderHome();return;}
  const [list,popular,box]=await Promise.allSettled([api('list'),api('popular'),state.profile?api('notices'):{items:[],unread:0}]);
  if(turn!==homeTurn)return;
  state.loaded=true;
  if(list.status==='fulfilled')state.posts=list.value.items||[];else notice(cleanError(list.reason));
  state.popular=popular.status==='fulfilled'?popular.value.items||[]:[];
  if(box.status==='fulfilled')state.notices=box.value;
  renderHome();renderNotices();
}
const loadDaily=setupDaily({api,state,esc,ib,notice,requireUser,cleanError});
async function refresh(){await Promise.all([loadHome(),loadDaily(),state.tab==='community'?loadFeed():null]);}
function renderNotices(){
  const n=Number(state.notices.unread||0),badge=$('#noticeCount');
  $('#noticeBtn').hidden=!state.profile;badge.hidden=!n;badge.textContent=n>9?'9+':n;$('#noticeBtn').title=n?'알림 '+n+'개':'알림';
}
async function noticesDialog(){
  if(!requireUser())return;
  dialog('<h2>알림</h2><div id="noticeList"><p>불러오는 중입니다...</p></div>');
  state.notices=await api('notices');renderNotices();
  const el=$('#noticeList');if(!el)return;
  el.innerHTML=state.notices.items.length?state.notices.items.map(n=>'<button type="button" class="notice-item'+(n.read?'':' unread')+'" data-open-post="'+esc(n.id)+'"><b>'+esc(n.title)+'</b><span>'+(n.read?'확인한 댓글':'새 댓글 '+n.count+'개')+' · '+esc(age(n.at))+'</span></button>').join(''):'<p class="helper-note">내 글에 댓글이 달리면 여기에서 알려드려요.</p>';
}
function renderProfile(){const box=$('#accountPanel');const actions=$('#accountActions');if(!state.user||!state.profile){box.innerHTML='<div class="empty-state">로그인하면 내 닉네임과 활동을 관리할 수 있습니다.</div>';actions.innerHTML='<button class="primary-btn" type="button" data-action="auth">로그인 · 가입하기</button>';return;}
box.innerHTML='<h2>'+esc(state.profile.nickname)+'</h2><p>공용 나눔에서는 닉네임만 표시됩니다. 이메일 주소는 다른 사용자에게 공개하지 않습니다.</p><div class="field-row"><input id="nicknameInput" class="input" aria-label="수정할 닉네임" maxlength="20" value="'+esc(state.profile.nickname)+'"><button class="primary-btn" data-action="saveNickname" type="button">변경</button></div><p class="helper-note">실명·전화번호·교회명 공개는 필수가 아닙니다.</p>';
actions.innerHTML=(state.profile.moderator?'<a class="outline-btn ib" href="/manage/" title="운영 관리">'+ib('shield','운영 관리')+'</a>':'')+'<button class="outline-btn ib" type="button" data-action="logout" title="로그아웃">'+ib('logout','로그아웃')+'</button><button class="danger-btn" type="button" data-action="deleteAccount">회원 탈퇴</button>';
}
function updateAuthState(){const manage=$('#manageLink');if(manage)manage.hidden=!state.profile?.moderator;$('#signedInBadge').hidden=!state.user||!state.profile;$('#signedInBadge').textContent=state.profile?.nickname||'';const authBtn=$('#authAction'),authLabel=state.user&&state.profile?'내 정보':'로그인 · 가입';(authBtn.querySelector('.ib-label')||authBtn).textContent=authLabel;authBtn.title=authLabel;authBtn.querySelector('use')?.setAttribute('href','/icons/ui.svg?v=4#'+(state.user&&state.profile?'user':'login'));renderProfile();renderSide();renderNotices();renderHome();renderFeed();}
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
  if(groupLogin){groupLogin=false;location.replace(loginNext);}
  else if(justLoggedIn&&state.profile.moderator)location.replace('/manage/');
}
async function registerAccount(form){
  const name=form.elements.name.value.trim(),nickname=form.elements.nickname.value.trim(),email=form.elements.email.value.trim(),password=form.elements.password.value;
  if(!form.elements.agree.checked)throw Error('이용 안내 및 개인정보 처리 안내에 동의해주세요.');
  // 서버와 같은 규칙입니다. 계정을 만든 뒤에 거절되면 같은 이메일로 다시 가입할 수 없으므로 먼저 확인합니다.
  if(nickname.length<2||nickname.length>20||!/^[\p{L}\p{N}\s_-]+$/u.test(nickname))throw Error('닉네임은 한글, 영문, 숫자로 2~20자 입력해주세요.');
  if(/관리자|운영자|공식/.test(nickname))throw Error('공식 운영진으로 혼동되는 이름은 사용할 수 없습니다.');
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
  if(state.user?.uid!==user?.uid){state.feed={items:null,next:null,q:''};state.posts=[];state.popular=[];state.loaded=false;state.notices={items:[],unread:0};++feedTurn;++homeTurn;}
  state.user=user;authReady=true;
  if(!user){state.profile=null;updateAuthState();await refresh();await openLinked();return;}
  try{
    const profile=await api('profile',{agreed:sessionStorage.getItem('cc-consented')==='1'});
    if(auth.currentUser?.uid!==user.uid)return;
    state.profile=profile;
    // 동의 표시는 이 계정에만 씁니다. 같은 탭에서 다른 계정이 로그인하면 다시 묻습니다.
    sessionStorage.removeItem('cc-consented');
    updateAuthState();if(!linkedPost)afterLogin();else markLogin(false);if(!skipRefresh)await refresh();await openLinked();
  }catch(e){
    if(auth.currentUser?.uid!==user.uid)return;
    state.profile=null;updateAuthState();refresh();
    if(e.code==='functions/failed-precondition'){consentDialog();}
    else if(e.code==='functions/permission-denied'){dialog('<h2>이용 안내</h2><p>'+esc(cleanError(e))+'</p><p>잘못된 조치라고 생각되면 <a href="/community-policy.html#contact">운영자에게 문의</a>해주세요.</p><button class="primary-btn" type="button" data-action="logout">로그아웃</button>');}
    else notice(cleanError(e));
  }
}
function consentDialog(){dialog('<h2>계속 이용하기</h2><p>크리스천 커뮤니티는 교회 승인 없이 참여할 수 있습니다. 이용 안내와 개인정보 처리 내용을 확인해주세요.</p><label class="checkbox-line"><input type="checkbox" id="lateConsent"><span><a href="/community-policy.html" target="_blank" rel="noopener" style="text-decoration:underline">이용 안내 및 개인정보 처리 안내</a>에 동의하며, 만 14세 이상입니다.</span></label><div class="inline" style="margin-top:17px"><button class="primary-btn" type="button" data-action="consentConfirm">동의하고 시작</button><button class="outline-btn" type="button" data-action="logout">취소하고 로그아웃</button></div>');}
function composeScope(){
  const open=OPEN_KINDS.includes($('#postKind').value);
  $('#composeScope').textContent=open?'로그인하지 않은 사람도 이 글과 댓글을 읽을 수 있어요. 실제 연락처, 주소, 다른 사람의 사진과 개인정보는 쓰지 마세요.':'로그인한 회원만 이 글을 읽을 수 있어요. 실제 연락처, 주소, 다른 사람의 개인정보는 쓰지 마세요.';
  $('#composeCheck').textContent=open?'이 글과 닉네임이 누구에게나 공개되는 것을 확인했습니다.':'이 글과 닉네임이 다른 회원에게 공개되는 것을 확인했습니다.';
  $('#composeForm [name=publicCheck]').checked=false;
  $('#composeForm [name=body]').placeholder={찬양:'찬양 제목과 좋았던 이유를 적어주세요. 가사 전체나 악보 대신 링크를 남겨주세요.',자료:'어떤 모임에서 어떻게 썼는지 적어주세요. 직접 만들었거나 나눠도 되는 자료만 올려주세요.',자유:'나누고 싶은 이야기를 적어주세요.'}[$('#postKind').value]||'기도 제목, 감사한 일, 도움이 필요한 내용이나 질문을 적어주세요.';
}
function compose(kind='자유'){
  if(!requireUser())return;
  dialog('<h2>글쓰기</h2><p id="composeScope"></p>'+
    '<form class="dialog-form" id="composeForm"><label class="field"><span>게시판</span><select name="kind" id="postKind">'+[['누구나 읽는 게시판',OPEN_KINDS],['회원만 읽는 게시판',MEMBER_KINDS]].map(([name,kinds])=>'<optgroup label="'+name+'">'+kinds.map(k=>'<option value="'+k+'" '+(kind===k?'selected':'')+'>'+kindNames[k]+'</option>').join('')+'</optgroup>').join('')+'</select></label>'+
    '<label class="field"><span>제목</span><input class="input" name="title" maxlength="70" minlength="2" placeholder="어떤 이야기를 나누고 싶나요?" required></label>'+
    '<label class="field"><span>내용 (10~1600자)</span><textarea name="body" minlength="10" maxlength="1600" required></textarea></label>'+
    '<label class="checkbox-line"><input type="checkbox" name="publicCheck" required><span id="composeCheck"></span></label>'+
    '<button class="primary-btn" type="submit">등록하기</button></form>');
  composeScope();$('#postKind').addEventListener('change',composeScope);
}
function renderComments(){
  const el=$('#commentsArea');if(!el)return;
  el.innerHTML=state.comments.length?state.comments.map(c=>'<div class="comment-item"><div class="meta"><b>'+esc(c.nickname)+'</b><span>'+esc(age(c.createdAt))+'</span>'+(c.hidden?'<span>검토 중</span>':'')+(state.profile&&!c.mine?'<span class="comment-tools"><button type="button" class="text-btn ib" title="댓글 신고" data-action="reportPost" data-comment="'+esc(c.id)+'">'+ib('flag','신고')+'</button><button type="button" class="text-btn ib" title="이 사람 차단" data-action="block" data-comment="'+esc(c.id)+'">'+ib('remove','차단')+'</button></span>':'')+(c.mine?'<button type="button" class="text-btn ib" title="댓글 삭제" data-action="deleteComment" data-comment="'+esc(c.id)+'">'+ib('trash','삭제')+'</button>':'')+'</div><p>'+esc(c.body)+'</p></div>').join(''):'<p class="helper-note">아직 댓글이 없습니다. 첫 응원이나 경험을 남겨주세요.</p>';
}
async function openPost(id){
  const post=[...state.feed.items||[],...state.posts,...state.popular].find(p=>p.id===id)||(await api('post',{id})).item;
  if(!post)return;
  const member=Boolean(state.profile);
  state.postId=id;state.post=post;state.comments=[];postUrl(id);
  dialog('<span class="post-kind">'+esc(post.kind)+(post.reported?' · 검토 중':'')+'</span><h2>'+esc(post.title)+'</h2><p class="helper-note">'+esc(post.nickname)+' · '+esc(age(post.createdAt))+'</p><p class="post-body-full">'+linkify(post.body)+'</p>'+
  '<div class="inline-actions"><button class="ib" type="button" data-action="react" title="'+esc(labels[post.kind]||'공감해요')+'">'+ib('heart',esc(labels[post.kind]||'공감해요'))+'<b>'+Number(post.reactions||0)+'</b></button>'+
  (post.open?'<button class="ib" type="button" data-action="sharePost" title="공유하기">'+ib('share','공유하기')+'</button>':'')+
  (post.mine?'<button class="ib" type="button" data-action="deletePost" title="내 글 삭제">'+ib('trash','내 글 삭제')+'</button>':'<button class="ib" type="button" data-action="reportPost" title="신고하기">'+ib('flag','신고하기')+'</button>'+(member?'<button class="ib" type="button" data-action="block" title="이 사람 차단">'+ib('remove','차단하기')+'</button>':''))+
  (state.profile?.moderator?'<button class="ib" type="button" data-action="moderatePost" title="'+(post.reported?'게시물 복구':'게시물 숨기기')+'">'+(post.reported?ib('eye','게시물 복구'):ib('eye-off','게시물 숨기기'))+'</button>':'')+'</div><hr style="border:0;border-top:1px solid var(--line)"><h3>댓글</h3><div id="commentsArea"><p>댓글을 불러오는 중입니다...</p></div>'+
  (!member?'<button class="primary-btn" type="button" data-action="auth">로그인하고 댓글 쓰기</button>':'<form class="dialog-form" id="commentForm"><label class="field"><span>댓글'+(post.open?' (누구나 볼 수 있어요)':'')+'</span><textarea name="body" maxlength="400" minlength="2" placeholder="연락처 대신 공개 댓글로 소통해주세요." required></textarea></label><button class="primary-btn" type="submit">댓글 남기기</button></form>'));
  if(state.notices.items.some(n=>n.id===id&&!n.read))api('readNotice',{id}).then(()=>{const n=state.notices.items.find(n=>n.id===id);if(n&&!n.read){n.read=true;state.notices.unread--;renderNotices();}}).catch(()=>{});
  await refreshComments();
}
async function openLinked(){
  if(!linkedPost)return;const id=linkedPost;
  try{await openPost(id);linkedPost=null;}
  catch(e){if(e.code==='functions/unauthenticated'){authDialog();notice('회원만 볼 수 있는 글입니다. 로그인하면 열어드릴게요.');}else{linkedPost=null;postUrl(null);notice(cleanError(e));}}
}
async function sharePost(){
  const url=location.origin+'/?post='+encodeURIComponent(state.postId),title=state.post.title;
  if(navigator.share){try{await navigator.share({title,url});}catch(e){if(e.name!=='AbortError')throw e;}return;}
  await navigator.clipboard.writeText(url);notice('글 주소를 복사했습니다.');
}
async function refreshComments(){if(!state.postId)return;try{const r=await api('comments',{id:state.postId});state.comments=r.items||[];renderComments();}catch(e){notice(cleanError(e));}}
async function reportDialog(comment=''){if(!state.postId)return;dialog('<h2>'+(comment?'댓글':'게시물')+' 신고</h2><p>스팸, 개인정보 노출, 부적절한 내용을 알려주세요. 세 명이 신고하면 운영자가 확인할 때까지 자동으로 숨겨집니다.</p><form id="reportForm" class="dialog-form"><input type="hidden" name="commentId" value="'+esc(comment)+'"><label class="field"><span>신고 사유</span><select name="reason">'+['스팸·광고','부적절한 표현','개인정보 노출','기타'].map(x=>'<option>'+esc(x)+'</option>').join('')+'</select></label><button class="primary-btn" type="submit">신고하기</button></form>');}
async function blocksDialog(){
  if(!requireUser())return;
  dialog('<h2>차단한 사람</h2><div id="blockList"><p>불러오는 중입니다...</p></div>');
  const {items}=await api('blocks'),el=$('#blockList');if(!el)return;
  el.innerHTML=items.length?items.map(b=>'<div class="block-item"><span><b>'+esc(b.nickname)+'</b><small>'+esc(age(b.createdAt))+' 차단</small></span><button class="outline-btn" type="button" data-action="unblock" data-id="'+esc(b.id)+'">차단 풀기</button></div>').join(''):'<p class="helper-note">차단한 사람이 없습니다.</p>';
}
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
  if(t.matches('[data-kind-nav]')){state.filter=t.dataset.kindNav;clearSearch();navigate('community');return;}
  if(t.matches('[data-filter]')){state.filter=t.dataset.filter;clearSearch();loadFeed();return;}
  if(t.matches('[data-open-post]')){try{await openPost(t.dataset.openPost);}catch(e){notice(cleanError(e));}return;}
  if(t.matches('[data-auth-mode]')){authDialog(t.dataset.authMode);return;}
  const action=t.dataset.action;if(!action)return;
  try{
    switch(action){
      case 'close':closeDialog();break;
      case 'auth':if(state.postId)linkedPost=state.postId;authDialog();break;
      case 'newPost':compose();break;
      case 'notices':await noticesDialog();break;
      case 'clearSearch':clearSearch();loadFeed();break;
      case 'sharePost':await sharePost();break;
      case 'google':await googleSignIn();break;
      case 'logout':sessionStorage.removeItem('cc-consented');await signOut(auth);closeDialog();notice('로그아웃했습니다.');break;
      case 'consentConfirm':
        if(!$('#lateConsent')?.checked){notice('이용 안내에 먼저 동의해주세요.');break;}
        sessionStorage.setItem('cc-consented','1');
        await initializeUser(auth.currentUser);if(state.profile){closeDialog();await refresh();}break;
      case 'resetPassword':{
        const email=$('#authForm [name=email]')?.value.trim()||prompt('비밀번호 재설정 이메일을 입력해주세요.');
        if(!email)break;await sendPasswordResetEmail(auth,email);notice('비밀번호 재설정 메일을 발송했습니다.');break;}
      case 'saveNickname':{if(!requireUser())break;const nick=$('#nicknameInput')?.value.trim();state.profile={...state.profile,...await api('setNickname',{nickname:nick})};renderProfile();updateAuthState();notice('닉네임이 변경되었습니다.');break;}
      case 'deleteAccount':await doDeleteAccount();break;
      case 'react':{const id=state.postId;if(!id||!requireUser())break;const v=await api('react',{id});notice(v.added?'마음을 전했습니다.':'이미 참여한 게시물입니다.');closeDialog();await refresh();break;}
      case 'deletePost':{if(!state.postId||!confirm('이 게시물을 삭제하시겠습니까?'))break;await api('delete',{id:state.postId});closeDialog();await refresh();notice('삭제했습니다.');break;}
      case 'reportPost':if(!requireUser())break;if(t.dataset.post)state.postId=t.dataset.post;await reportDialog(t.dataset.comment);break;
      case 'block':{
        if(!requireUser()||!confirm('이 사람의 글과 댓글이 나에게 보이지 않게 됩니다. 상대에게는 알리지 않아요. 차단할까요?'))break;
        await api('block',{id:t.dataset.post||state.postId,commentId:t.dataset.comment||''});notice('차단했습니다. 내 정보에서 풀 수 있어요.');
        if(t.dataset.post){}else if(t.dataset.comment)await refreshComments();else closeDialog();await refresh();break;}
      case 'blocks':await blocksDialog();break;
      case 'unblock':await api('unblock',{id:t.dataset.id});await blocksDialog();await refresh();break;
      case 'moderatePost':{
        const p=state.post;
        if(!p)break;
        await api('moderate',{id:state.postId,hidden:!p.reported});
        closeDialog();await refresh();notice('게시물 검토 상태가 변경되었습니다.');break;
      }
      case 'deleteComment':{if(!state.postId||!confirm('댓글을 삭제하시겠습니까?'))break;await api('deleteComment',{id:state.postId,commentId:t.dataset.comment});await refreshComments();break;}
      default:break;
    }
  }catch(e){notice(cleanError(e));}
});
function clearSearch(){state.feed.q='';$('#searchInput').value='';}
document.addEventListener('submit',async ev=>{
  const form=ev.target;
  if(form.id==='searchForm'){
    ev.preventDefault();const q=form.elements.q.value.trim();
    if(!q){clearSearch();loadFeed();return;}
    if(q.replace(/\s/g,'').length<2){notice('검색어를 두 글자 이상 입력해주세요.');return;}
    state.feed.q=q;loadFeed();return;
  }
  if(!['authForm','composeForm','commentForm','reportForm'].includes(form.id))return;
  ev.preventDefault();
  const btn=form.querySelector('button[type=submit]');if(btn)btn.disabled=true;
  try{
    if(form.id==='authForm'){if(form.elements.mode.value==='register')await signup(form);else await login(form);}
    else if(form.id==='composeForm'){
      if(!requireUser())return;
      if(!form.elements.publicCheck.checked)throw Error('공개 안내를 확인해주세요.');
      await api('create',{kind:form.elements.kind.value,title:form.elements.title.value,body:form.elements.body.value});
      closeDialog();state.filter='전체';clearSearch();navigate('community');await loadHome();notice('글이 등록되었습니다.');
    }
    else if(form.id==='commentForm'){
      await api('comment',{id:state.postId,body:form.elements.body.value});form.reset();await refreshComments();await refresh();notice('댓글이 등록되었습니다.');
    }
    else if(form.id==='reportForm'){
      await api('report',{id:state.postId,commentId:form.elements.commentId.value,reason:form.elements.reason.value});closeDialog();await refresh();notice('신고가 접수되었습니다.');
    }
  }catch(e){notice(cleanError(e));}
  finally{if(btn)btn.disabled=false;}
});
$('#newPostBtn').addEventListener('click',()=>compose(state.filter==='전체'?'자유':state.filter));
$('#authAction').addEventListener('click',()=>state.user&&state.profile?navigate('me'):authDialog());
$('#homeQuizBtn').addEventListener('click',()=>{navigate('play');$('#bqLaunch')?.click();});
$('#moreBtn').addEventListener('click',()=>loadFeed(true));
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
  const next=new URL(location.href);next.searchParams.delete('login');next.searchParams.delete('next');history.replaceState(null,'',next);
}
onAuthStateChanged(auth,user=>{initializeUser(user).catch(e=>notice(cleanError(e)));if(!user&&groupLogin)authDialog();});
