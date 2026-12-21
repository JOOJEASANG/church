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
  const defaultApp=initializeApp({projectId:'church-399cb',databaseURL:'https://church-399cb-default-rtdb.firebaseio.com'});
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
}
