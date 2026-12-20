'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const { _testing }=require('../community-hub.js');

test('공개 게시물 미리보기에는 회원 이메일이나 UID가 없다',()=>{
 const p={kind:'감사',title:'좋은 하루',body:'오늘도 감사합니다',authorUid:'secret_uid',nickname:'말씀산책',createdAt:100,
   updatedAt:100,reactions:2,comments:1};
 const view=_testing.postView('test_post',p,'another');
 assert.equal(view.nickname,'말씀산책');
 assert.equal(view.mine,false);
 assert.ok(!JSON.stringify(view).includes('secret_uid'));
 assert.ok(!Object.hasOwn(view,'email'));
});
test('게시물에서 공개 연락처 위험 패턴을 탐지한다',()=>{
 assert.equal(_testing.personalContact('연락처는 010-1234-5678'),true);
 assert.equal(_testing.personalContact('hello@example.com'),true);
 assert.equal(_testing.personalContact('기도해주세요'),false);
});
test('한국 시간 기준 일별 한도를 계산한다',()=>{
 const date=Date.parse('2026-12-20T16:00:00Z');
 assert.equal(_testing.dateKey(date),'2026-12-21');
});
test('게시물 문자열 정리가 길이를 제한한다',()=>{
 assert.equal(_testing.trim('  축복  ',20),'축복');
 assert.equal(_testing.trim('abcde',3),'abc');
});
