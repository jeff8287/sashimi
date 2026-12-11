import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeBandContent, noticeFromPost, postFromPostPageResponse, postsFromFeedResponse } from '../src/band-collector.mjs';

const kst = (value) => new Date(`${value}+09:00`).getTime();
const band = { id: 'band-test', url: 'https://www.band.us/band/1/post' };
const seoul = {
  id: 'band-seoul', url: 'https://www.band.us/band/00000001/post',
  imageText: true, imageTextPattern: '\\d{1,2}/\\d{1,2}[^\\n]*단가표', priceDateFromText: true
};
const photo = (name) => ({ photo_url: `http://coresos.phinf.naver.net/a/${name}.jpg` });

test('BAND API 본문의 HTML 이스케이프와 band 태그를 푼다', () => {
  assert.equal(decodeBandContent('입고일 &gt;&gt; 화, 목<br>A &amp; B <band:hashtag>#광어</band:hashtag>'), '입고일 >> 화, 목\nA & B #광어');
});

test('두 피드 API 응답 형식에서 게시글을 꺼낸다', () => {
  const post = { post_no: 7, created_at: kst('2026-09-24T07:00:00'), content: 'x' };
  assert.deepEqual(postsFromFeedResponse({ result_data: { items: [{ type: 'post', post }] } }), [post]);
  assert.deepEqual(postsFromFeedResponse({ result_data: { items: [post] } }), [post]);
  assert.deepEqual(postsFromFeedResponse({ result_data: {} }), []);
});

test('게시글 주소의 묶음 응답에서 게시글을 꺼내고, 삭제된 글은 없는 것으로 본다', () => {
  const post = { post_no: 9050, created_at: kst('2026-12-10T07:53:30'), content: 'x' };
  const body = { result_data: { batch_result: [{ result_data: { post } }, { result_data: { emotions: [] } }] } };
  assert.deepEqual(postFromPostPageResponse(body), post);
  assert.equal(postFromPostPageResponse(null), null);
  assert.equal(postFromPostPageResponse({ result_data: { batch_result: [{ result_data: {} }] } }), null);
});

test('목표 날짜의 글만 원문 전체로 수집한다', () => {
  const post = {
    post_no: 2242, created_at: kst('2026-09-24T08:03:00'), content: '광어 kg 30,000원\n'.repeat(80),
    author: { name: '노량진참조은수산' }, web_url: 'https://band.us/band/1/post/2242'
  };
  const notice = noticeFromPost(band, post, '2026-09-24');
  assert.equal(notice.sourcePostId, '2242');
  assert.equal(notice.author, '노량진참조은수산');
  assert.equal(notice.postedAt, '2026-09-23T23:03:00.000Z');
  assert.equal(notice.text.length, post.content.trim().length);
  assert.deepEqual(notice.imageUrls, []);
  assert.equal(noticeFromPost(band, post, '2026-09-23'), null);
});

test('서울수산 전날 밤 단가표는 제목 날짜로, 사진은 원본 https 주소로 수집한다', () => {
  const post = {
    post_no: 3211, created_at: kst('2026-09-23T23:15:00'), content: '2026 9/24 목요일 단가표입니다',
    attachment: { photo: [photo('one'), photo('two'), photo('one')] }
  };
  const notice = noticeFromPost(seoul, post, '2026-09-24');
  assert.equal(notice.postedAt, '2026-09-23T15:00:00.000Z');
  assert.deepEqual(notice.imageUrls, ['https://coresos-phinf.pstatic.net/a/one.jpg', 'https://coresos-phinf.pstatic.net/a/two.jpg']);
  assert.equal(noticeFromPost(seoul, post, '2026-09-23'), null);

  const readAtOwnAddress = { ...post, attachment: { video: {}, photo: { 82508822271: photo('one'), 82511021397: photo('two') } } };
  assert.deepEqual(noticeFromPost(seoul, readAtOwnAddress, '2026-09-24').imageUrls, notice.imageUrls);

  const fillet = { ...post, post_no: 3210, content: '9/24 목요일 필렛예약 게시글입니다\n예약금은 단가표에 같이 표기되며' };
  assert.deepEqual(noticeFromPost(seoul, fillet, '2026-09-24').imageUrls, []);
});
