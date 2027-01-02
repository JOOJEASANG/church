'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getDatabase}=require('firebase-admin/database');

if(!process.env.FIREBASE_DATABASE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST){
  test('공용 커뮤니티 통합테스트는 Firebase Auth + Database Emulator에서 실행',{skip:true},()=>{});
}else{
  const app=initializeApp({projectId:'church-399cb',databaseURL:'https://church-399cb-default-rtdb.firebaseio.com'},'community-integration');
  const db=getDatabase(app),auth=getAuth(app);
  // community-hub uses default admin app, so initialize a default app as well.
  const defaultApp=initializeApp({projectId:'church-399cb',databaseURL:'https://church-399cb-default-rtdb.firebaseio.com',storageBucket:'church-399cb.firebasestorage.app'});
  const { _testing }=require('../community-hub.js');
  const ids=Array.from({length:5},(_,i)=>'community-test-'+process.pid+'-'+i);
  const req=(uid,action,extra={})=>_testing.callable({auth:{uid},data:{action,...extra}});
  let postId=null,commentId=null;
  async function shouldFail(code,run){await assert.rejects(run,e=>{assert.equal(e.code,code);return true;});}
  test.after(async()=>{
    if(postId)await Promise.all([
      db.ref('communityPosts/'+postId).remove(),
      db.ref('communityComments/'+postId).remove(),
      db.ref('communityReactions/'+postId).remove(),
      db.ref('communityReports/'+postId).remove(),
      db.ref('communityReportCounts/'+postId).remove(),
      db.ref('communityModerationQueue/'+postId).remove()
    ]);
    await Promise.all(ids.flatMap(uid=>[
      db.ref('users/'+uid).remove(),
      db.ref('communityProfiles/'+uid).remove(),
      db.ref('communityQuota/'+uid).remove(),
      db.ref('admins/'+uid).remove()
    ]));
    await Promise.allSettled(ids.map(uid=>auth.deleteUser(uid)));
    await Promise.all([deleteApp(app),deleteApp(defaultApp)]);
  });
  test('가입 직후 고른 닉네임을 늦게 도착한 임시 닉네임이 덮어쓰지 않는다', async()=>{
    const uid='community-race-'+process.pid,path='communityProfiles/'+uid;
    await auth.createUser({uid,email:uid+'@example.test',displayName:'테스트 회원'});
    const proto=Object.getPrototypeOf(getDatabase().ref(path)),get=proto.get;
    try{
      // 'profile'이 빈 닉네임을 읽은 바로 뒤에 setNickname이 저장되는 순서를 만듭니다.
      proto.get=async function(...args){
        const snap=await get.apply(this,args);
        if(this.toString().endsWith(path)){proto.get=get;await db.ref(path).set({nickname:'먼저고른이름',updatedAt:1});}
        return snap;
      };
      assert.equal((await req(uid,'profile',{agreed:true})).nickname,'먼저고른이름');
      assert.equal((await db.ref(path+'/nickname').get()).val(),'먼저고른이름');
    }finally{
      proto.get=get;
      await Promise.all([db.ref('users/'+uid).remove(),db.ref(path).remove(),auth.deleteUser(uid)]);
    }
  });
  test('이전 교회 자료: 최고관리자만 확인·백업·삭제하고 계정과 커뮤니티 글은 남긴다', async()=>{
    const boss='legacy-boss-'+process.pid,helper='legacy-admin-'+process.pid,bucket=require('firebase-admin/storage').getStorage().bucket();
    const shared=['users/'+boss,'admins/'+boss,'communityPosts/legacy-keep','escapeGames/legacy-keep'];
    await db.ref().update({['users/'+boss]:{displayName:'관리자',status:'approved'},['admins/'+boss]:{role:'super'},
      ['users/'+helper]:{displayName:'일반 관리자',status:'approved'},['admins/'+helper]:{role:'admin'},
      'communityPosts/legacy-keep':{title:'남길 글'},'escapeGames/legacy-keep':{title:'남길 작품'},
      announcements:{a:{title:'공지'},b:{title:'공지2'}},userNotes:{u1:{'2026-01-01':'묵상'}},
      config:{church:{name:'교회'},security:{bootstrapAdminUid:'x'}}});
    for(const name of ['bulletins/a.pdf','posts/u1/a.png','escape-media/u1/g1/keep01.png'])await bucket.file(name).save('x');
    try{
      for(const action of ['legacySummary','legacyBackup','legacyDelete'])await shouldFail('permission-denied',()=>req(helper,action,{id:'announcements',confirm:'이전 자료 삭제'}));
      const before=await req(boss,'legacySummary');
      assert.deepEqual(Object.fromEntries(before.items.map(x=>[x.id,x.count])),{announcements:2,config:1,userNotes:1});
      assert.equal(before.files,2);
      assert.deepEqual((await req(boss,'legacyBackup',{id:'config'})).data,{church:{name:'교회'}});
      for(const id of ['users','admins','communityPosts','constructor'])await shouldFail('invalid-argument',()=>req(boss,'legacyBackup',{id}));
      await shouldFail('failed-precondition',()=>req(boss,'legacyDelete',{confirm:'삭제'}));
      assert.ok((await db.ref('announcements/a').get()).exists());
      const after=await req(boss,'legacyDelete',{confirm:before.confirm});
      assert.deepEqual([after.items,after.files],[[],0]);
      for(const path of [...shared,'config/security/bootstrapAdminUid'])assert.ok((await db.ref(path).get()).exists(),path);
      assert.deepEqual(await bucket.file('escape-media/u1/g1/keep01.png').exists(),[true]);
    }finally{
      await Promise.all([...shared,'users/'+helper,'admins/'+helper,'announcements','userNotes','config'].map(path=>db.ref(path).remove()));
      await bucket.file('escape-media/u1/g1/keep01.png').delete({ignoreNotFound:true});
    }
  });
  test('회원가입 → 닉네임 → 게시물 → 공감/댓글 → 신고/검토 → 삭제', async()=>{
    await Promise.all(ids.map(uid=>auth.createUser({uid,email:uid+'@example.test',displayName:'테스트 회원'})));
    await shouldFail('failed-precondition',()=>req(ids[0],'profile',{agreed:false}));
    const profile=await req(ids[0],'profile',{agreed:true});
    assert.equal(profile.status,'pending');
    assert.match(profile.nickname,/^이웃-/);
    await req(ids[1],'profile',{agreed:true});
    await req(ids[2],'profile',{agreed:true});
    await req(ids[3],'profile',{agreed:true});
    await req(ids[4],'profile',{agreed:true});
    await shouldFail('invalid-argument',()=>req(ids[0],'setNickname',{nickname:'관리자님'}));
    assert.equal((await req(ids[0],'setNickname',{nickname:'말씀산책'})).nickname,'말씀산책');
    await shouldFail('invalid-argument',()=>req(ids[0],'create',{
      kind:'기도',title:'연락주세요',body:'전화번호는 010-1234-5678 입니다. 연락해주세요.'
    }));
    const data=await req(ids[0],'create',{kind:'기도',title:'함께 기도 부탁드립니다',
      body:'새로운 일을 시작하는 과정에 지혜와 용기를 얻도록 기도 부탁드립니다.'});
    postId=data.id;
    const list=await req(ids[1],'list');
    const post=list.items.find(p=>p.id===postId);
    assert.equal(post.nickname,'말씀산책');
    assert.ok(!JSON.stringify(post).includes(ids[0]));
    await shouldFail('permission-denied',()=>req(ids[1],'delete',{id:postId}));
    assert.equal((await req(ids[1],'react',{id:postId})).added,true);
    assert.equal((await req(ids[1],'react',{id:postId})).added,false);
    const comment=await req(ids[1],'comment',{id:postId,body:'저도 함께 기도하겠습니다.'});
    commentId=comment.id;
    assert.equal((await req(ids[0],'comments',{id:postId})).items[0].body,'저도 함께 기도하겠습니다.');
    await shouldFail('permission-denied',()=>req(ids[2],'deleteComment',{id:postId,commentId}));
    await req(ids[1],'deleteComment',{id:postId,commentId});
    assert.equal((await req(ids[0],'comments',{id:postId})).items.length,0);
    for(const uid of ids.slice(1,4))await req(uid,'report',{id:postId,reason:'스팸·광고'});
    await shouldFail('permission-denied',()=>req(ids[1],'comments',{id:postId}));
    assert.ok((await req(ids[0],'list')).items.some(p=>p.id===postId && p.reported));
    assert.ok(!(await req(ids[1],'list')).items.some(p=>p.id===postId));
    const queue=await db.ref('communityModerationQueue/'+postId).get();
    assert.equal(queue.child('reportCount').val(),3);
    assert.equal(queue.child('hidden').val(),true);
    assert.equal(queue.child('status').val(),'pending');
    await shouldFail('permission-denied',()=>req(ids[1],'adminOverview'));
    await db.ref('admins/'+ids[0]).set({name:'테스트 운영자',role:'super',createdAt:Date.now()});
    const dashboard=await req(ids[0],'adminOverview');
    assert.ok(dashboard.queue.some(p=>p.id===postId && p.reports===3));
    await shouldFail('not-found',()=>req(ids[0],'moderate',{id:'missing_test_post',hidden:true}));
    assert.equal((await db.ref('communityPosts/missing_test_post').get()).exists(),false);
    await shouldFail('invalid-argument',()=>req(ids[0],'moderate',{id:postId,hidden:'no'}));
    await req(ids[0],'moderate',{id:postId,hidden:false});
    assert.equal((await db.ref('communityPosts/'+postId+'/hidden').get()).val(),false);
    assert.equal((await db.ref('communityModerationQueue/'+postId+'/reviewedAtCount').get()).val(),3);
    // A new report after review must not immediately re-hide the restored post.
    await req(ids[4],'report',{id:postId,reason:'부적절한 표현'});
    assert.equal((await db.ref('communityPosts/'+postId+'/hidden').get()).val(),false);
    assert.equal((await db.ref('communityModerationQueue/'+postId+'/status').get()).val(),'pending');
    await req(ids[0],'moderate',{id:postId,hidden:true});
    assert.equal((await db.ref('communityPosts/'+postId+'/hidden').get()).val(),true);
    await req(ids[0],'moderate',{id:postId,hidden:false});
    assert.equal((await req(ids[0],'delete',{id:postId})).ok,true);
    assert.equal((await db.ref('communityModerationQueue/'+postId).get()).exists(),false);
    assert.equal((await db.ref('communityReportCounts/'+postId).get()).exists(),false);
    assert.ok(!(await req(ids[0],'list')).items.some(p=>p.id===postId));
  });
  test('비회원은 공개 게시판의 숨기지 않은 글만 읽는다', async()=>{
    const guest=(action,extra={})=>_testing.callable({data:{action,...extra}});
    const [writer,other]=[ids[0]+'-open',ids[1]+'-open'];
    const made=[];
    try{
      for(const uid of [writer,other]){
        await auth.createUser({uid,email:uid+'@example.test'});
        await _testing.callable({auth:{uid},data:{action:'profile',agreed:true}});
      }
      const write=async kind=>{const r=await req(writer,'create',{kind,title:kind+' 게시판 글',body:'게시판 공개 범위를 확인하는 글입니다.'});made.push(r.id);return r.id;};
      const open=await write('자유'),closed=await write('기도');
      await req(other,'comment',{id:open,body:'반가워요'});
      const seen=(await guest('list')).items;
      assert.ok(seen.some(p=>p.id===open));
      assert.ok(!seen.some(p=>p.id===closed));
      assert.ok(seen.every(p=>p.open&&!p.mine));
      assert.ok(!JSON.stringify(seen).includes(writer));
      assert.equal((await guest('post',{id:open})).item.title,'자유 게시판 글');
      const comments=(await guest('comments',{id:open})).items;
      assert.equal(comments.length,1);
      assert.equal(comments[0].mine,false);
      for(const action of ['post','comments'])await shouldFail('unauthenticated',()=>guest(action,{id:closed}));
      for(const action of ['create','comment','react','report','delete','moderate','adminOverview'])
        await shouldFail('unauthenticated',()=>guest(action,{id:open,kind:'자유',title:'비회원 글',body:'비회원이 쓰려는 글입니다.'}));
      const mine=(await req(other,'list')).items.map(p=>p.id);
      assert.ok(mine.includes(open)&&mine.includes(closed));
      assert.equal((await req(other,'post',{id:closed})).item.open,false);
      await db.ref('communityPosts/'+open+'/hidden').set(true);
      assert.ok(!(await guest('list')).items.some(p=>p.id===open));
      for(const action of ['post','comments'])await shouldFail('unauthenticated',()=>guest(action,{id:open}));
    }finally{
      await Promise.all([...made.flatMap(id=>['communityPosts/','communityComments/'].map(p=>db.ref(p+id).remove())),
        ...[writer,other].flatMap(uid=>['users/','communityProfiles/','communityQuota/'].map(p=>db.ref(p+uid).remove()))]);
      await Promise.allSettled([writer,other].map(uid=>auth.deleteUser(uid)));
    }
  });
  test('오늘의 나눔: 하루 한 줄, 아멘, 신고, 삭제', async()=>{
    const today=_testing.dateKey(),id='daily-'+today,seen=(await _testing.callable({data:{action:'daily'}})).items.length;
    await req(ids[1],'dailyWrite',{body:'가족과 함께 예배드려서 감사해요',date:today});
    await shouldFail('already-exists',()=>req(ids[1],'dailyWrite',{body:'한 번 더',date:today}));
    await shouldFail('failed-precondition',()=>req(ids[2],'dailyWrite',{body:'지난 날에 쓰기',date:'2020-01-01'}));
    await shouldFail('invalid-argument',()=>req(ids[2],'dailyWrite',{body:'010-1234-5678',date:today}));
    await shouldFail('invalid-argument',()=>req(ids[2],'daily',{date:'2020-01-01'}));
    await shouldFail('unauthenticated',()=>_testing.callable({data:{action:'dailyWrite',body:'손님',date:today}}));
    const mine=(await req(ids[1],'daily')).items.find(x=>x.mine),commentId=mine.id;
    await shouldFail('invalid-argument',()=>req(ids[1],'amen',{id,commentId}));
    await req(ids[2],'amen',{id,commentId});await req(ids[2],'amen',{id,commentId});
    const view=(await req(ids[2],'daily')).items.find(x=>x.id===commentId);
    assert.deepEqual([view.amens,view.amened,view.mine],[1,true,false]);
    await req(ids[2],'amen',{id,commentId,on:false});
    const guest=await _testing.callable({data:{action:'daily'}});
    assert.equal(guest.items.length,seen+1);
    assert.equal(guest.items.find(x=>x.id===commentId).amens,0);
    assert.ok(!JSON.stringify(guest).includes(ids[1]));
    for(const [action,extra] of [['react',{}],['delete',{}],['comment',{body:'댓글 쓰기'}],['report',{reason:'기타'}],['moderate',{hidden:true}]])
      await shouldFail('invalid-argument',()=>req(ids[0],action,{id,...extra}));
    await req(ids[2],'amen',{id,commentId});
    for(const uid of [ids[2],ids[3],ids[4]])await req(uid,'report',{id,commentId,reason:'기타'});
    assert.ok(!(await _testing.callable({data:{action:'daily'}})).items.some(x=>x.id===commentId));
    await shouldFail('not-found',()=>req(ids[3],'amen',{id,commentId}));
    await req(ids[1],'deleteComment',{id,commentId});
    for(const path of ['communityPosts/'+id,'communityAmens/'+id+'/'+commentId,'communityModerationQueue/'+commentId,'communityReports/'+commentId])
      assert.equal((await db.ref(path).get()).exists(),false,path);
  });
  test('더 보기, 검색, 인기글, 댓글 알림', async()=>{
    const guest=(action,extra={})=>_testing.callable({data:{action,...extra}});
    const [writer,other]=[ids[2]+'-more',ids[3]+'-more'];
    const base=Date.now()-1000000,keys=[];
    try{
      for(const uid of [writer,other]){
        await auth.createUser({uid,email:uid+'@example.test'});
        await _testing.callable({auth:{uid},data:{action:'profile',agreed:true}});
      }
      // 같은 시각에 쓴 글도 빠지거나 겹치지 않아야 합니다.
      for(let i=0;i<50;i++){
        const open=i%2===0,at=base+Math.floor(i/4),ref=db.ref('communityPosts').push();
        keys.push(ref.key);
        await ref.set({kind:open?'찬양':'감사',title:'더보기 '+i,body:open?'은혜로운 찬양 이야기':'은혜로운 비밀 이야기',nickname:'별이',authorUid:writer,createdAt:at,updatedAt:at,reactions:i===10?9:i===11?20:0,comments:0,hidden:i===12,...(open?{openAt:at}:{})});
      }
      _testing.forget();
      const walk=async(call,extra={})=>{const seen=[];let before;for(let n=0;n<20;n++){const r=await call('list',{...extra,before});assert.ok(r.items.length<=20);seen.push(...r.items.map(p=>p.id));if(!r.next)return seen;before=r.next;}assert.fail('목록이 끝나지 않습니다.');};
      const mine=id=>keys.includes(id);
      const all=(await walk((a,e)=>req(other,a,e))).filter(mine);
      assert.equal(all.length,49);assert.equal(new Set(all).size,49);
      assert.equal((await walk((a,e)=>req(other,a,e),{kind:'감사'})).filter(mine).length,25);
      assert.equal((await walk(guest)).filter(mine).length,24);
      assert.equal((await walk(guest,{kind:'감사'})).length,0);
      await shouldFail('invalid-argument',()=>guest('list',{before:'x'}));
      await shouldFail('invalid-argument',()=>guest('list',{kind:'없는게시판'}));
      await shouldFail('invalid-argument',()=>guest('search',{q:'은'}));
      assert.ok((await guest('search',{q:'은혜로운 찬양'})).items.length>0);
      assert.equal((await guest('search',{q:'비밀 이야기'})).items.filter(p=>mine(p.id)).length,0);
      assert.ok((await req(other,'search',{q:'비밀 이야기'})).items.length>0);
      assert.ok((await guest('popular')).items.some(p=>p.id===keys[10]));
      assert.ok(!(await guest('popular')).items.some(p=>p.id===keys[11]));
      assert.ok((await req(other,'popular')).items.some(p=>p.id===keys[11]));
      await db.ref('communityPosts/'+keys[10]+'/hidden').set(true);
      assert.ok(!(await guest('popular')).items.some(p=>p.id===keys[10]));
      assert.ok(!(await guest('search',{q:'더보기 10'})).items.some(p=>p.id===keys[10]));
      const target=keys[20];
      await req(writer,'comment',{id:target,body:'내가 쓴 댓글'});
      assert.equal((await req(writer,'notices')).unread,0);
      await req(other,'comment',{id:target,body:'첫 댓글'});await req(other,'comment',{id:target,body:'둘째 댓글'});
      let box=await req(writer,'notices');
      assert.equal(box.unread,1);assert.equal(box.items[0].count,2);assert.equal(box.items[0].id,target);
      assert.ok(!JSON.stringify(box).includes(other));
      await req(writer,'readNotice',{id:target});
      assert.equal((await req(writer,'notices')).unread,0);
      await req(other,'comment',{id:target,body:'셋째 댓글'});
      box=await req(writer,'notices');assert.equal(box.unread,1);assert.equal(box.items[0].count,1);
      await req(writer,'readNotice',{id:'-not-there'});
      assert.equal((await req(writer,'notices')).items.length,1);
      await req(writer,'delete',{id:target});
      assert.equal((await req(writer,'notices')).items.length,0);
      for(const action of ['notices','readNotice'])await shouldFail('unauthenticated',()=>guest(action,{id:target}));
    }finally{
      await Promise.all([...keys.flatMap(id=>['communityPosts/','communityComments/'].map(p=>db.ref(p+id).remove())),
        ...[writer,other].flatMap(uid=>['users/','communityProfiles/','communityQuota/','communityNotices/'].map(p=>db.ref(p+uid).remove()))]);
      await Promise.allSettled([writer,other].map(uid=>auth.deleteUser(uid)));
    }
  });
  test('차단, 댓글 신고, 이용 정지, 커뮤니티 운영자', async()=>{
    const people=['a','b','c','d','e','boss'].map(x=>ids[4]+'-safe-'+x),[a,b,c,d,e,boss]=people;
    let post;
    try{
      for(const uid of people){await auth.createUser({uid,email:uid+'@example.test'});await req(uid,'profile',{agreed:true});}
      await db.ref('admins/'+boss).set({name:'대표',role:'super'});
      post=(await req(a,'create',{kind:'자유',title:'안전 기능 시험 글',body:'차단과 신고를 확인하는 글입니다.'})).id;
      const say=async(uid,body)=>(await req(uid,'comment',{id:post,body})).id;
      const has=async(uid,cid)=>(await req(uid,'comments',{id:post})).items.some(x=>x.id===cid);
      const rude=await say(b,'나쁜 댓글입니다');
      // 차단: 나에게만 보이지 않고 알림도 오지 않습니다.
      await req(a,'readNotice',{id:post});
      await req(a,'block',{id:post,commentId:rude});await req(a,'block',{id:post,commentId:rude});
      assert.equal(await has(a,rude),false);assert.equal(await has(c,rude),true);
      await say(b,'또 쓴 댓글');assert.equal((await req(a,'notices')).unread,0);
      await req(b,'block',{id:post});
      assert.ok(!(await req(b,'list')).items.some(p=>p.id===post));
      await shouldFail('invalid-argument',()=>req(a,'block',{id:post}));
      const blocks=(await req(a,'blocks')).items;
      assert.equal(blocks.length,1);assert.ok(!JSON.stringify(blocks).includes(b));
      await req(a,'unblock',{id:blocks[0].id});assert.equal(await has(a,rude),true);
      // 댓글 신고 세 건이면 숨기고, 글은 그대로 둡니다.
      await shouldFail('invalid-argument',()=>req(b,'report',{id:post,commentId:rude,reason:'기타'}));
      for(const uid of [a,c,d])await req(uid,'report',{id:post,commentId:rude,reason:'부적절한 표현'});
      assert.equal(await has(c,rude),false);assert.equal(await has(boss,rude),true);
      assert.equal((await _testing.callable({data:{action:'comments',id:post}})).items.some(x=>x.id===rude),false);
      assert.ok((await req(c,'list')).items.some(p=>p.id===post));
      // 운영자 지정은 최고관리자만, 권한은 게시판에만.
      await shouldFail('permission-denied',()=>req(a,'addModerator',{email:e+'@example.test'}));
      await shouldFail('not-found',()=>req(boss,'addModerator',{email:'nobody@example.test'}));
      await req(boss,'addModerator',{email:(e+'@example.test').toUpperCase()});
      assert.equal((await db.ref('admins/'+e).get()).exists(),false);
      const view=await req(e,'adminOverview');
      assert.equal(view.canManage,false);assert.equal(view.moderators.length,0);
      const row=view.queue.find(x=>x.id===rude);
      assert.equal(row.kind,'댓글');assert.equal(row.postId,post);assert.equal(row.hidden,true);
      await shouldFail('permission-denied',()=>req(e,'addModerator',{email:a+'@example.test'}));
      await shouldFail('permission-denied',()=>req(e,'removeModerator',{id:e}));
      await req(e,'moderate',{id:post,commentId:rude,hidden:false});assert.equal(await has(c,rude),true);
      // 이용 정지
      await shouldFail('permission-denied',()=>req(a,'suspend',{id:post,commentId:rude,days:7,reason:'기타'}));
      await shouldFail('invalid-argument',()=>req(e,'suspend',{id:post,commentId:rude,days:3,reason:'기타'}));
      await shouldFail('invalid-argument',()=>req(e,'suspend',{id:post,commentId:rude,reason:'기타'}));
      const staff=await say(boss,'안내 댓글입니다');
      await shouldFail('failed-precondition',()=>req(e,'suspend',{id:post,commentId:staff,days:7,reason:'기타'}));
      await req(e,'suspend',{id:post,commentId:rude,days:7,reason:'부적절한 표현'});
      await assert.rejects(()=>req(b,'profile'),x=>x.code==='permission-denied'&&/까지 이용이 정지/.test(x.message)&&/부적절한 표현/.test(x.message));
      const held=(await req(boss,'adminOverview'));
      assert.ok(held.suspended.some(x=>x.id===b));assert.ok(held.moderators.some(x=>x.id===e));
      const {escapeRoom}=require('../escape-room.js'),{youthGroup}=require('../youth-group.js');
      for(const f of [escapeRoom,youthGroup])await assert.rejects(()=>f.run({auth:{uid:b},data:{action:'mine'}}),x=>x.code==='permission-denied'&&/정지/.test(x.message));
      await db.ref('communitySuspended/'+b+'/until').set(Date.now()-1);await req(b,'profile');
      await req(e,'suspend',{id:post,commentId:rude,days:0,reason:'기타'});await shouldFail('permission-denied',()=>req(b,'list'));
      await req(e,'unsuspend',{id:b});await req(b,'profile');
      await req(boss,'removeModerator',{id:e});await shouldFail('permission-denied',()=>req(e,'adminOverview'));
      await req(b,'deleteComment',{id:post,commentId:rude});
      assert.equal((await db.ref('communityModerationQueue/'+rude).get()).exists(),false);
    }finally{
      if(post)await req(boss,'delete',{id:post}).catch(()=>{});
      await Promise.all(people.flatMap(uid=>['users/','admins/','communityProfiles/','communityQuota/','communityNotices/','communityBlocks/','communityModerators/','communitySuspended/'].map(p=>db.ref(p+uid).remove())));
      await Promise.allSettled(people.map(uid=>auth.deleteUser(uid)));
    }
  });
}
