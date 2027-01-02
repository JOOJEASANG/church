import { app, auth, storage } from '/firebase-init.js';
import { onAuthStateChanged, signInWithEmailAndPassword } from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-auth.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-functions.js';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-storage.js';

const cloud = httpsCallable(getFunctions(app,'asia-northeast3'),'escapeRoom',{timeout:65000});
const root=document.getElementById('main'), modal=document.getElementById('modalRoot');
const uiIcon=n=>'<svg class="icon" aria-hidden="true"><use href="/icons/ui.svg?v=4#'+n+'"/></svg>';
const ib=(n,label)=>uiIcon(n)+'<span class="ib-label">'+label+'</span>';
const state={user:null,page:'',room:null,run:null,edit:null,activeStep:'',poll:null,scanStep:new URL(location.href).searchParams.get('step')||''};
const el=(s,p=document)=>p.querySelector(s), all=(s,p=document)=>[...p.querySelectorAll(s)];
const safe=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const err=e=>String(e?.message||'다시 시도해주세요.').replace(/^FirebaseError:\s*/i,'').replace(/^functions\/[\w-]+:\s*/i,'');
const api=async(action,data={})=>(await cloud({action,...data})).data||{};
const img=(path,alt='이미지')=>path?'<img class="image-preview" data-storage="'+safe(path)+'" alt="'+safe(alt)+'">':'';
const button=(label,action,extra='')=>'<button type="button" class="btn '+extra+'" data-action="'+action+'">'+label+'</button>';
const time=ms=>{const s=Math.max(0,Math.floor(ms/1000));return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');};
let toastTimer;
function toast(t){const holder=el('#toastRoot');holder.textContent='';const v=document.createElement('div');v.className='toast';v.textContent=t;holder.appendChild(v);clearTimeout(toastTimer);toastTimer=setTimeout(()=>v.remove(),3100);}
function loading(t='불러오는 중...'){root.innerHTML='<div class="empty">'+safe(t)+'</div>';}
function imageUrls(){all('img[data-storage]',root).forEach(async i=>{try{i.src=await getDownloadURL(storageRef(storage,i.dataset.storage));}catch(e){i.style.display='none';}});}
function stop(){if(state.poll)clearInterval(state.poll);state.poll=null;}
function page(kind){state.page=kind;window.scrollTo(0,0);}
function runKey(roomId){return 'escapeRun:'+(state.user?.uid||'')+':'+roomId;}
function rememberRun(){
  if(state.user&&state.room&&state.run)try{localStorage.setItem(runKey(state.room.id),state.run.id);}catch{}
}
function restoreRun(data){
  state.run=data.run;state.room=data.room;
  state.activeStep=state.scanStep&&state.room.steps.some(s=>s.id===state.scanStep)
    ?state.scanStep:(state.room.steps.find(s=>!state.run.solved?.[s.id])||state.room.steps[0]).id;
  state.scanStep='';
  rememberRun();runPage();
}
async function resumeRoom(roomId){
  let saved='';
  try{saved=localStorage.getItem(runKey(roomId))||'';}catch{}
  if(!saved)return false;
  try{
    const data=await api('getRun',{runId:saved});
    if(data.run.roomId!==roomId||data.run.finishedAt)return false;
    restoreRun(data);return true;
  }catch{
    try{localStorage.removeItem(runKey(roomId));}catch{}
    return false;
  }
}
function message(e){root.innerHTML='<div class="panel"><h2>처리하지 못했습니다</h2><p>'+safe(err(e))+'</p>'+button('목록으로','home')+'</div>';}
function authScreen(){stop();page('auth');root.innerHTML='<div class="panel" style="max-width:480px;margin:35px auto"><h2>방탈출에 오신 걸 환영합니다</h2><p class="muted">가입한 기독교인이라면 교회 승인을 기다릴 필요 없이 게임에 참여할 수 있습니다.</p><form id="loginForm"><label class="field"><span>이메일</span><input id="loginEmail" class="input" type="email" autocomplete="email" required></label><label class="field"><span>비밀번호</span><input id="loginPassword" class="input" type="password" autocomplete="current-password" required></label><button class="btn primary full">로그인</button></form><div class="actions"><a class="btn" target="_blank" rel="noopener" href="/?login=1&amp;next=escape">회원가입 · Google 로그인</a></div><p class="help">최초 회원가입은 홈페이지에서 진행한 뒤 방탈출로 돌아오세요.</p></div>';}
function card(r,own){
  const buttons=own
    ? '<div class="inline"><button class="btn primary small ib" title="수정하기" data-action="edit" data-room="'+safe(r.id)+'">'+ib('pen','수정하기')+'</button><button class="btn small ib" title="미리 플레이" data-action="open" data-room="'+safe(r.id)+'">'+ib('play','미리 플레이')+'</button></div>'
    : '<button class="btn primary small" data-action="open" data-room="'+safe(r.id)+'">도전하기</button>';
  return '<article class="card"><div class="meta"><span class="chip">'+safe(r.theme||'성경')+'</span><span class="chip">'+Number(r.stepCount||0)+'문제</span>'
    +(own?'<span class="chip">'+(r.hiddenByAdmin?'운영자 숨김':r.published?'공개':'임시저장')+'</span>':'')+'</div><h3>'+safe(r.title)+'</h3><p>'
    +safe(r.description||'문제를 해결하고 최종 암호를 완성하세요.')+'</p>'+buttons+'</article>';
}
async function home(){stop();modal.innerHTML='';history.replaceState(null,'','/escape/');page('home');loading('공개된 게임을 불러오는 중...');try{const data=await api('list');const rooms=data.rooms||[];root.innerHTML='<section class="hero"><h1>정답을 모아<br>마지막 문을 여세요.</h1><p>문제마다 QR코드를 스캔하고 암호 조각을 모아 최종 문장을 완성해보세요. 혼자서도 팀으로도 가능합니다.</p><div class="pill-row"><span class="pill">문제별 QR</span><span class="pill">개인 · 조별 도전</span><span class="pill">직접 제작</span></div><div class="actions">'+button('+ 방탈출 만들기','create','primary')+button('내 작품 관리','my')+button('팀 코드 참가','joinPrompt')+'</div></section><section class="section"><div class="section-title"><h2>공개된 방탈출</h2></div><div class="grid">'+(rooms.length?rooms.map(r=>card(r,false)).join(''):'<div class="empty">아직 공개된 작품이 없습니다. 첫 방탈출을 만들어보세요.</div>')+'</div></section>';}catch(e){message(e);}}
async function myGames(){stop();page('my');loading();try{const data=await api('myGames'),rooms=data.rooms||[];root.innerHTML='<div class="section-title"><h2>내 방탈출 작품</h2>'+button('+ 새 작품','create','primary')+'</div><div class="grid">'+(rooms.length?rooms.map(r=>card(r,true)).join(''):'<div class="empty">제작한 작품이 없습니다.</div>')+'</div><div class="actions">'+button('전체 목록','home')+'</div>';}catch(e){message(e);}}
function newStep(){return{id:'step'+crypto.randomUUID().replaceAll('-','').slice(0,20),title:'',question:'',answer:'',fragment:'',imagePath:'',hints:[]};}
async function create(){loading('편집기 준비 중...');try{const a=await api('createDraft');state.edit={id:a.id,title:'',theme:'성경',description:'',author:'',imagePath:'',published:false,steps:[newStep()]};editor();}catch(e){message(e);}}
async function edit(id){loading();try{const a=await api('editorGet',{roomId:id});state.edit={...a.game,id:a.id};state.edit.steps=(a.game.steps||[]).map(s=>({...s,hints:(s.hints||[]).map(h=>({...h}))}));if(!state.edit.steps.length)state.edit.steps.push(newStep());editor();}catch(e){message(e);}}
function formField(label,key,value,kind='input',attrs=''){return '<label class="field"><span>'+label+'</span>'+(kind==='textarea'?'<textarea data-root="'+key+'" '+attrs+'>'+safe(value||'')+'</textarea>':'<input data-root="'+key+'" value="'+safe(value||'')+'" '+attrs+'>')+'</label>';}
function uploadBox(mode,i=-1,j=-1){return '<div class="upload-line"><label class="field"><span>그림 업로드 · JPG/PNG/WebP · 5MB 이하</span><input type="file" accept="image/png,image/jpeg,image/webp" data-upload="'+mode+'" data-step="'+i+'" data-hint="'+j+'"></label></div>';}
function hintField(h,i,j){return '<div class="hint-box"><div class="step-head"><b>힌트 '+(j+1)+'</b><button class="btn danger small ib" title="삭제" data-action="delHint" data-step="'+i+'" data-hint="'+j+'">'+ib('trash','삭제')+'</button></div><label class="field"><span>힌트 내용</span><textarea data-step="'+i+'" data-hint="'+j+'" data-field="text">'+safe(h.text||'')+'</textarea></label>'+img(h.imagePath,'힌트 이미지')+uploadBox('hint',i,j)+'</div>';}
function stepField(s,i){return '<article class="step-editor"><div class="step-head"><h3>문제 '+(i+1)+'</h3><div class="inline"><button class="btn small ib" title="QR코드" data-action="stepQr" data-step="'+i+'">'+ib('qr','QR코드')+'</button><button class="btn small danger ib" title="삭제" data-action="delStep" data-step="'+i+'">'+ib('trash','삭제')+'</button></div></div><label class="field"><span>문제 제목</span><input data-step="'+i+'" data-field="title" value="'+safe(s.title||'')+'" placeholder="첫 번째 비밀"></label><label class="field"><span>문제 내용 *</span><textarea data-step="'+i+'" data-field="question" placeholder="문제를 입력하세요">'+safe(s.question||'')+'</textarea></label>'+img(s.imagePath,'문제 그림')+uploadBox('step',i)+'<div class="form2"><label class="field"><span>개별 문제 정답 *</span><input data-step="'+i+'" data-field="answer" value="'+safe(s.answer||'')+'" placeholder="예: 요한복음"></label><label class="field"><span>획득할 암호 조각 *</span><input data-step="'+i+'" data-field="fragment" value="'+safe(s.fragment||'')+'" placeholder="예: 사랑"></label></div><p class="help">정답과 암호 조각은 달라도 됩니다. 정답은 서버에서 판정하고 암호 조각만 참가자에게 보여줍니다.</p><div class="section-title"><h3>힌트 · '+s.hints.length+'/3</h3>'+(s.hints.length<3?'<button class="btn small" data-action="addHint" data-step="'+i+'">+ 힌트</button>':'')+'</div>'+s.hints.map((h,j)=>hintField(h,i,j)).join('')+'</article>';}
function sync(){if(!state.edit)return;all('[data-root]',root).forEach(e=>state.edit[e.dataset.root]=e.value);all('[data-field][data-step]',root).forEach(e=>{const s=state.edit.steps[Number(e.dataset.step)];if(!s)return;if(Number(e.dataset.hint)>=0&&e.hasAttribute('data-hint')){const h=s.hints[Number(e.dataset.hint)];if(h)h[e.dataset.field]=e.value;}else s[e.dataset.field]=e.value;});}
function editor(){stop();page('editor');const r=state.edit;if(!r)return;const preview=r.steps.map(s=>(s.fragment||'?').trim()).join('');root.innerHTML='<div class="section-title"><div><h2>방탈출 제작실</h2><p>문제·정답·암호 조각·힌트·그림을 직접 만드세요.</p></div>'+button('내 작품','my')+'</div><div class="panel"><div class="form2">'+formField('방탈출 제목 *','title',r.title)+formField('주제','theme',r.theme)+'</div>'+formField('작품 소개','description',r.description,'textarea')+formField('제작자 표시명','author',r.author)+img(r.imagePath,'표지 이미지')+uploadBox('cover')+'<p class="help">그림을 먼저 업로드하고 저장 버튼을 눌러주세요. 임시저장된 작품은 본인만 볼 수 있습니다.</p></div><section class="section"><div class="section-title"><h2>문제 편집 · '+r.steps.length+'개</h2>'+button('+ 문제 추가','addStep','primary small')+'</div><div class="steps">'+r.steps.map((s,i)=>stepField(s,i)).join('')+'</div></section><section class="panel" style="margin-top:17px"><h3>최종 문장</h3><p class="help">모든 문제에서 획득한 조각을 순서대로 이어서 탈출하게 됩니다.</p><div class="pieces">'+r.steps.map((s,i)=>'<span class="piece">'+(i+1)+'. '+safe(s.fragment||'?')+'</span>').join('')+'</div><strong>'+safe(preview||'암호 조각을 입력하세요')+'</strong><div class="actions">'+button('임시저장','save','primary')+button(r.published?'수정 저장 · 공개 유지':'전체 공개','publish','primary')+button('전체 문제 QR 인쇄','allQr')+(r.published?button('비공개 전환','unpublish'):'')+button('작품 삭제','delete','danger')+'</div></section>';imageUrls();}
async function upload(input){if(!state.edit||!state.user)return;const f=input.files?.[0];if(!f)return;const types={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};const extension=types[f.type];if(!extension||f.size>5*1024*1024||f.size<1){toast('5MB 이하 JPG, PNG, WebP만 업로드할 수 있습니다.');return;}sync();input.disabled=true;toast('이미지를 업로드하고 있습니다.');try{const path='escape-media/'+state.user.uid+'/'+state.edit.id+'/'+crypto.randomUUID().replaceAll('-','')+'.'+extension;await uploadBytes(storageRef(storage,path),f,{contentType:f.type,customMetadata:{ownerUid:state.user.uid}});const kind=input.dataset.upload;const s=state.edit.steps[Number(input.dataset.step)];if(kind==='cover')state.edit.imagePath=path;else if(kind==='step')s.imagePath=path;else if(kind==='hint')s.hints[Number(input.dataset.hint)].imagePath=path;editor();toast('업로드 완료. 아래 저장 버튼도 눌러주세요.');}catch(e){toast('업로드 실패: '+err(e));}finally{input.disabled=false;}}
async function save(published,silent=false){if(!state.edit)return false;sync();const r=state.edit;try{await api('save',{roomId:r.id,title:r.title,description:r.description,theme:r.theme,author:r.author,imagePath:r.imagePath,published,steps:r.steps});r.published=published;if(!silent){editor();toast(published?'작품을 공개했습니다.':'임시저장했습니다.');}return true;}catch(e){toast('저장 실패: '+err(e));return false;}}
async function removeGame(){if(!confirm('이 작품을 영구 삭제하시겠습니까?'))return;try{if(state.edit.published&&!await save(false,true))return;await api('delete',{roomId:state.edit.id});state.edit=null;toast('삭제했습니다.');myGames();}catch(e){toast(err(e));}}
async function qr(roomId,ids=[],runId=''){try{const data=await api('qr',{roomId,stepIds:ids,runId,baseUrl:location.origin+'/escape/',originHost:location.hostname});const rows=data.codes||[];modal.innerHTML='<div class="modal-back"><div class="modal" role="dialog" aria-modal="true" aria-label="방탈출 QR코드"><button class="modal-close" data-action="close">×</button><h2>QR코드 출력·공유</h2><p class="help">QR을 출력해 교회나 수련회 장소에 붙이면 스마트폰 카메라로 문제를 열 수 있습니다.</p><div class="qr-grid">'+rows.map(c=>'<article class="qr-tile"><b>'+(c.id==='room'?'방탈출 입장':c.id==='team'?'팀 참가': '문제 '+(((state.edit?.steps||state.room?.steps||[]).findIndex(s=>s.id===c.id))+1))+'</b><img src="'+safe(c.image)+'" alt="QR코드"><p>'+safe(c.url)+'</p><button class="btn small ib" title="링크 복사" data-action="copy" data-url="'+safe(c.url)+'">'+ib('copy','링크 복사')+'</button></article>').join('')+'</div><div class="actions">'+button('인쇄하기','print','primary')+button('닫기','close')+'</div></div></div>';}catch(e){toast('QR 생성 실패: '+err(e));}}
async function intro(id){stop();modal.innerHTML='';page('intro');loading('방탈출을 불러오는 중...');try{if(await resumeRoom(id))return;const data=await api('get',{roomId:id});const r=data.room;state.room=r;history.replaceState(null,'','/escape/?room='+encodeURIComponent(id)+(state.scanStep?'&step='+encodeURIComponent(state.scanStep):''));root.innerHTML='<div class="panel" style="max-width:780px;margin:auto"><span class="chip">'+safe(r.theme)+'</span><h2 style="font-size:calc(28px*var(--fs,.92));margin-top:12px">'+safe(r.title)+'</h2><p class="muted">'+safe(r.description||'각 문제를 풀어 암호 조각을 얻으세요.')+'</p>'+img(r.imagePath,'방탈출 표지')+'<p class="meta"><span class="chip">총 '+r.stepCount+'문제</span> <span class="chip">문제별 QR</span> <span class="chip">개인 · 팀 가능</span></p>'+(state.scanStep?'<div class="status">문제 QR을 스캔했습니다. 게임 시작 후 해당 문제를 열겠습니다.</div>':'')+'<div class="actions">'+button('혼자 시작','solo','primary')+button('새 팀 만들기','team','primary')+button('기존 팀 참가','joinPrompt')+button('문제별 QR','introQr')+button('탈출 랭킹','ranking')+'</div><p class="help">팀으로 시작하면 팀원 초대 QR과 8자리 참가 코드가 생성됩니다. 팀의 문제 해결 상황과 힌트가 공유됩니다.</p></div>';imageUrls();}catch(e){message(e);}}
async function start(mode){const name=mode==='team'?prompt('팀 이름을 입력해주세요.','우리 팀'):'';if(mode==='team'&&name===null)return;loading('게임을 시작하는 중...');try{const data=await api('createRun',{roomId:state.room.id,mode,teamName:name||'우리 팀'});state.run=data.run;state.room=data.room;state.activeStep=state.scanStep&&state.room.steps.some(s=>s.id===state.scanStep)?state.scanStep:state.room.steps[0].id;state.scanStep='';rememberRun();runPage();}catch(e){message(e);}}
async function joinRun(input){loading('팀에 참가하는 중...');try{const data=await api('joinRun',input);state.run=data.run;state.room=data.room;state.activeStep=state.scanStep&&state.room.steps.some(s=>s.id===state.scanStep)?state.scanStep:state.room.steps.find(s=>!state.run.solved?.[s.id])?.id||state.room.steps[0].id;state.scanStep='';rememberRun();runPage();}catch(e){message(e);}}
function joinPrompt(){modal.innerHTML='<div class="modal-back"><div class="modal" role="dialog" aria-modal="true"><button class="modal-close" data-action="close">×</button><h2>팀 참가하기</h2><form id="joinForm"><label class="field"><span>8자리 팀 코드</span><input class="input" id="joinCode" maxlength="8" placeholder="A1B2C3D4" required></label><button class="btn primary" type="submit">참가하기</button></form></div></div>';el('#joinCode')?.focus();}
function pieces(){return state.room.steps.map((s,i)=>'<span class="piece '+(state.run.solved?.[s.id]?'':'pending')+'">'+(i+1)+'. '+safe(state.run.solved?.[s.id]?.fragment||'???')+'</span>').join('');}
// 팀원이 문제를 풀어 화면을 다시 그려도, 쓰고 있던 답과 커서·스크롤 위치를 지킵니다.
function runDraft(){if(state.page!=='run'||state.submitting)return null;const input=el('#answer')||el('#finalAnswer');if(!input)return null;return{id:input.id,step:input.dataset.step||'',value:input.value,focused:document.activeElement===input,start:input.selectionStart,end:input.selectionEnd,y:window.scrollY};}
function restoreDraft(draft){if(!draft)return;const input=el('#'+draft.id);if(!input||(input.dataset.step||'')!==draft.step)return;input.value=draft.value;if(draft.focused){input.focus({preventScroll:true});input.setSelectionRange(draft.start,draft.end);}window.scrollTo(0,draft.y);}
function renderRun(){const r=state.run,g=state.room;if(!r||!g)return;const draft=runDraft();page('run');const solved=r.solved||{},count=g.steps.filter(s=>solved[s.id]).length,total=g.steps.length;if(!g.steps.some(s=>s.id===state.activeStep))state.activeStep=g.steps[0].id;const step=g.steps.find(s=>s.id===state.activeStep),opened=r.hints?.[step.id]||[];root.innerHTML='<div class="panel"><div class="run-header"><div><span class="chip">'+(r.mode==='team'?'팀 협력 모드':'개인 모드')+'</span><h1 class="run-headline">'+safe(g.title)+'</h1><p class="muted">'+(r.mode==='team'?safe(r.teamName)+' · '+r.members.length+'명 참여':'혼자 차근차근 해결해보세요.')+'</p></div><div><div class="timer" id="runTimer">'+time((r.finishedAt||Date.now())-r.startedAt)+'</div><small class="muted">진행 시간</small></div></div><div class="progress"><i style="width:'+Math.round(count/total*100)+'%"></i></div><b>'+count+' / '+total+' 문제 해결</b> <small class="muted">힌트 '+r.hintCount+'회 · 오답 '+r.wrongCount+'회</small>'+(r.mode==='team'?'<div class="status">팀 참가 코드 <span class="kbd">'+safe(r.joinCode)+'</span> · '+r.members.map(m=>safe(m.name)).join(' / ')+'</div>'+button('팀 참가 QR코드','teamQr','small'):'')+'<div class="step-list">'+g.steps.map((s,i)=>'<button class="step-pill '+(s.id===state.activeStep?'active ':'')+(solved[s.id]?'solved':'')+'" data-action="choose" data-step="'+safe(s.id)+'">'+(solved[s.id]?'✓ ':'')+'문제 '+(i+1)+'</button>').join('')+'</div></div><section class="panel puzzle"><div class="step-head"><div><span class="chip">MISSION '+(g.steps.indexOf(step)+1)+'</span><h3>'+safe(step.title)+'</h3></div>'+button('QR 보기','puzzleQr','small')+'</div><div class="puzzle-q">'+safe(step.question)+'</div>'+img(step.imagePath,'문제 이미지')+(solved[step.id]?'<div class="status">정답입니다! 암호 조각 획득</div><span class="fragment">'+safe(solved[step.id].fragment)+'</span>':'<form id="answerForm" class="section"><label class="field"><span>문제 정답 입력</span><div class="answer-row"><input class="input" id="answer" data-step="'+safe(step.id)+'" autocomplete="off" placeholder="정답을 입력하세요" required><button type="submit" class="btn primary">정답 확인</button></div></label></form>')+'<div class="section-title" style="margin-top:19px"><h3>힌트</h3><small>'+opened.length+' / '+step.hintCount+' 확인</small></div>'+opened.map(h=>'<div class="hint-open"><b>힌트 '+(h.index+1)+'</b><div>'+safe(h.text)+'</div>'+img(h.imagePath,'힌트 이미지')+'</div>').join('')+(opened.length<step.hintCount&&!r.finishedAt?button('💡 다음 힌트 확인','hint','small'):'')+'</section><section class="panel"><h3>최종 문장 완성</h3><p class="help">모든 문제를 해결하면 조각을 순서대로 연결해 탈출할 수 있습니다.</p><div class="pieces">'+pieces()+'</div>'+(count===total&&!r.finishedAt?'<form id="finishForm"><label class="field"><span>최종 문장 / 암호</span><div class="answer-row"><input class="input" id="finalAnswer" placeholder="조각을 연결해서 입력하세요" required><button class="btn primary" type="submit">탈출하기</button></div></label></form>':'')+(r.finishedAt?'<div class="status"><b>탈출 성공!</b> 걸린 시간 '+time(r.finishedAt-r.startedAt)+'</div>':'')+'<div class="actions">'+button('탈출 랭킹','ranking')+(g.published?button('처음부터 다시','restart'):'')+button('다른 게임 보기','home')+'</div></section>';imageUrls();updateTimer();restoreDraft(draft);if(r.finishedAt){stop();toast('탈출 성공! 축하합니다.');}}
function updateTimer(){const t=el('#runTimer');if(t&&state.run)t.textContent=time((state.run.finishedAt||Date.now())-state.run.startedAt);}
function runPage(){modal.innerHTML='';history.replaceState(null,'','/escape/?run='+encodeURIComponent(state.run.id));renderRun();stop();if(!state.run.finishedAt)state.poll=setInterval(async()=>{if(state.page!=='run'||!state.run)return;try{const v=await api('getRun',{runId:state.run.id});const old=JSON.stringify([state.run.solved,state.run.hints,state.run.members,state.run.finishedAt]);const current=JSON.stringify([v.run.solved,v.run.hints,v.run.members,v.run.finishedAt]);state.run=v.run;state.room=v.room;if(old!==current)renderRun();else updateTimer();}catch(e){console.warn('[escape] poll',e?.code);}},4000);}
async function answer(value){try{const v=await api('answer',{runId:state.run.id,stepId:state.activeStep,answer:value});state.run=v.run;if(v.correct){toast('정답! 암호 조각을 획득했습니다.');state.activeStep=state.room.steps.find(s=>!state.run.solved?.[s.id])?.id||state.activeStep;}else toast('정답이 아닙니다. 다시 도전하세요.');renderRun();}catch(e){toast(err(e));}}
async function hint(){const step=state.room.steps.find(s=>s.id===state.activeStep);const opened=state.run.hints?.[step.id]||[];try{const v=await api('hint',{runId:state.run.id,stepId:step.id,index:opened.length});state.run=v.run;renderRun();}catch(e){toast(err(e));}}
async function finish(value){try{const v=await api('finish',{runId:state.run.id,finalAnswer:value});if(!v.success)return toast(v.message||'최종 문장이 일치하지 않습니다.');state.run=v.run;renderRun();}catch(e){toast(err(e));}}
async function ranking(){const roomId=state.run?.roomId||state.room?.id;if(!roomId)return;try{const v=await api('leaderboard',{roomId,runId:state.run?.id||''});modal.innerHTML='<div class="modal-back"><div class="modal" role="dialog" aria-modal="true"><button class="modal-close" data-action="close">×</button><h2>탈출 기록</h2><p class="help">힌트 1회당 60초, 오답 1회당 15초가 순위 계산에 추가됩니다.</p><div class="board">'+(v.ranks?.length?v.ranks.map(r=>'<div class="board-row"><b>'+r.rank+'위</b><span>'+safe(r.name)+'<br><small class="muted">'+(r.mode==='team'?'팀':'개인')+' · 힌트 '+r.hintCount+' · 오답 '+r.wrongCount+'</small></span><strong>'+time(r.durationMs)+'</strong></div>').join(''):'<div class="empty">아직 탈출 성공 기록이 없습니다.</div>')+'</div>'+button('닫기','close')+'</div></div>';}catch(e){toast(err(e));}}
async function route(){if(!state.user)return authScreen();const q=new URL(location.href).searchParams;if(q.get('run')){
    const runId=q.get('run');
    try{const data=await api('getRun',{runId});return restoreRun(data);}
    catch{return joinRun({runId});}
  }if(q.get('room'))return intro(q.get('room'));return home();}
el('#topBack').onclick=home;
document.addEventListener('click',async event=>{const b=event.target.closest('[data-action]');if(!b)return;const a=b.dataset.action,s=Number(b.dataset.step),h=Number(b.dataset.hint);if(state.page==='editor')sync();try{switch(a){
case 'home':await home();break;
case 'my':await myGames();break;
case 'create':await create();break;
case 'edit':await edit(b.dataset.room);break;
case 'open':await intro(b.dataset.room);break;
case 'solo':await start('solo');break;
case 'team':await start('team');break;
case 'joinPrompt':joinPrompt();break;
case 'close':modal.innerHTML='';break;
case 'addStep':if(state.edit.steps.length>=30){toast('문제는 최대 30개입니다.');break;}state.edit.steps.push(newStep());editor();break;
case 'delStep':if(state.edit.steps.length<=1){toast('최소 1문제가 필요합니다.');break;}if(confirm('이 문제를 삭제할까요?')){state.edit.steps.splice(s,1);editor();}break;
case 'addHint':if(state.edit.steps[s].hints.length<3){state.edit.steps[s].hints.push({text:'',imagePath:''});editor();}break;
case 'delHint':state.edit.steps[s].hints.splice(h,1);editor();break;
case 'save':await save(Boolean(state.edit.published));break;
case 'publish':await save(true);break;
case 'unpublish':await save(false);break;
case 'delete':await removeGame();break;
case 'allQr':if(await save(state.edit.published,true))await qr(state.edit.id,state.edit.steps.map(x=>x.id));break;
case 'stepQr':if(await save(state.edit.published,true))await qr(state.edit.id,[state.edit.steps[s].id]);break;
case 'introQr':await qr(state.room.id,state.room.steps.map(x=>x.id));break;
case 'puzzleQr':await qr(state.room.id,[state.activeStep]);break;
case 'teamQr':await qr(state.room.id,[],state.run.id);break;
case 'choose':state.activeStep=b.dataset.step;renderRun();break;
case 'hint':await hint();break;
case 'ranking':await ranking();break;
case 'restart':{
  if(!state.run||!state.room)break;
  if(!confirm('현재 진행 중인 게임 대신 처음부터 새로 시작할까요?'))break;
  const id=state.room.id;
  try{localStorage.removeItem(runKey(id));}catch{}
  state.run=null;state.scanStep='';state.activeStep='';
  await intro(id);break;
}
case 'print':window.print();break;
case 'copy':try{await navigator.clipboard.writeText(b.dataset.url);toast('링크 복사 완료');}catch{toast('복사할 수 없습니다.');}break;
}}catch(e){toast(err(e));}});
document.addEventListener('change',e=>{const input=e.target.closest('[data-upload]');if(input)upload(input);});
document.addEventListener('submit',async e=>{const f=e.target;if(!['loginForm','joinForm','answerForm','finishForm'].includes(f.id))return;e.preventDefault();const btn=f.querySelector('[type=submit]');if(btn)btn.disabled=true;state.submitting=true;try{if(f.id==='loginForm')await signInWithEmailAndPassword(auth,el('#loginEmail').value.trim(),el('#loginPassword').value);if(f.id==='joinForm'){const code=el('#joinCode').value.trim();modal.innerHTML='';await joinRun({code});}if(f.id==='answerForm')await answer(el('#answer').value.trim());if(f.id==='finishForm')await finish(el('#finalAnswer').value.trim());}catch(error){toast(err(error));}finally{state.submitting=false;if(btn)btn.disabled=false;}});
onAuthStateChanged(auth,u=>{const old=state.user?.uid;state.user=u;el('#userLabel').textContent=u?.displayName||'로그인 필요';if(old&&u&&old===u.uid)return;route();});
