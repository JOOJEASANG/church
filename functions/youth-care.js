'use strict';
/* 공동체의 출석체크와 성경읽기. 명단은 계정이 없는 사람도 넣을 수 있습니다.
 * youthCare/{공동체} = people, days/{날짜}/{사람}, plan, done/{사람}/{d순서}
 * 리더는 모두의 기록을, 멤버와 개인 링크로 들어온 사람은 자기 기록만 봅니다. */
const crypto = require('node:crypto');
const QRCode = require('qrcode');
const { BOOKS, portions } = require('./bible-chapters');

const READ_URL = 'https://church-korea.web.app/read/#';
const MARKS = ['here', 'late', 'away'];
const MAX_PEOPLE = 200, KEEP_DAYS = 400, DAY = 86400000, LINK_DAYS = 90, HISTORY_LIMIT = 10;
const LEGACY_LINK_DEADLINE = Date.UTC(2027, 0, 30);

module.exports = ({ bad, obj, id, text, ref, read, hash, groupFor, activeMembers }) => {
  const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const root = (gid) => `youthCare/${gid}`;
  const own = (o, key) => (Object.hasOwn(obj(o), key) ? o[key] : null);
  function dateOf(v) {
    const s = String(v ?? '') || today();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s)) || new Date(s).toISOString().slice(0, 10) !== s) bad('날짜를 확인해주세요.');
    return s;
  }
  function attendDate(v) {
    const s = dateOf(v);
    if (s > today()) bad('앞으로 올 날짜는 출석을 적을 수 없습니다.');
    if (Date.parse(s) < Date.parse(today()) - KEEP_DAYS * DAY) bad('출석은 지난 400일까지만 적을 수 있습니다.');
    return s;
  }
  const cutoff = () => new Date(Date.parse(today()) - KEEP_DAYS * DAY).toISOString().slice(0, 10);
  const allDays = (care) => Object.keys(obj(care.days)).sort();
  const daysOf = (care) => allDays(care).filter(date => date >= cutoff());
  const historyRows = (care) => Object.entries(obj(care.history)).filter(([, h]) => h && Number(h.endedAt) >= Date.now() - KEEP_DAYS * DAY).sort((a,b) => b[1].endedAt - a[1].endedAt).slice(0, HISTORY_LIMIT);
  const historyView = (care, pid) => historyRows(care).map(([key, h]) => ({
    id:key, title:h.plan.title, start:h.plan.start, endedAt:h.endedAt, total:planParts(h.plan).length,
    done:doneList(h,pid,planParts(h.plan).length).length
  }));
  function attendance(care, pid) {
    const list = daysOf(care).map((date) => [date, care.days[date][pid]]).filter(([, mark]) => mark);
    const count = (mark) => list.filter(([, m]) => m === mark).length;
    let missed = 0;
    for (const [, mark] of [...list].reverse()) { if (mark !== 'away') break; missed += 1; }
    return { here: count('here'), late: count('late'), away: count('away'), missed, recent: list.slice(-8).map(([date, mark]) => ({ date, mark })) };
  }
  const planParts = (plan) => portions(plan.from, plan.to, plan.perDay);
  const doneList = (care, pid, total) => Object.keys(obj(care.done?.[pid])).map((k) => Number(k.slice(1))).filter((n) => Number.isInteger(n) && n >= 0 && n < total).sort((a, b) => a - b);
  function planView(plan) {
    if (!plan) return null;
    const parts = planParts(plan), passed = Math.floor((Date.parse(today()) - Date.parse(plan.start)) / DAY);
    return { revision: plan.revision || null, title: plan.title, start: plan.start, from: plan.from, to: plan.to, perDay: plan.perDay, parts, now: Math.min(parts.length - 1, passed), ended: passed >= parts.length };
  }
  const personView = (care, pid, plan) => ({ id: pid, name: care.people[pid].name, attendance: attendance(care, pid), done: plan ? doneList(care, pid, plan.parts.length) : [], history: historyView(care,pid), linked: Boolean(care.people[pid].uid), hasLink: Boolean(care.people[pid].link), linkExpiresAt: care.people[pid].linkExpiresAt || (care.people[pid].link ? LEGACY_LINK_DEADLINE : 0) });
  const careOf = async (gid) => obj(await read(root(gid)));
  async function prune(gid, care) {
    const updates = {}, keep = new Set(historyRows(care).map(([key])=>key));
    for (const day of allDays(care)) if (day < cutoff()) updates[`days/${day}`] = null;
    for (const key of Object.keys(obj(care.history))) if (!keep.has(key)) updates[`history/${key}`] = null;
    if (Object.keys(updates).length) await ref(root(gid)).update(updates);
  }
  async function changePlan(gid, next) {
    const when = Date.now(), archiveId = ref(root(gid)).push().key;
    const saved = await ref(root(gid)).transaction(raw => {
      if (!raw) raw = {};
      const care = obj(raw), history = {...obj(care.history)};
      if (care.plan) history[archiveId] = {plan:care.plan, done:obj(care.done), endedAt:when};
      const kept = Object.fromEntries(historyRows({history}));
      return {...care, history:kept, plan:next, done:null};
    },undefined,false);
    if (!saved.committed) bad('읽기표를 변경하지 못했습니다. 다시 시도해주세요.','aborted');
  }

  async function view(uid, groupId, date) {
    const { gid, group, me } = await groupFor(uid, groupId);
    const care = await careOf(gid), plan = planView(care.plan), people = Object.entries(obj(care.people));
    if (me.role === "teacher") await prune(gid, care);
    const mine = people.find(([, p]) => p.uid === uid);
    const base = { id: gid, name: group.name, today: today(), plan, mine: mine ? personView(care, mine[0], plan) : null };
    if (me.role !== 'teacher') return { ...base, teacher: false };
    const day = attendDate(date);
    const linked = new Set(people.map(([,p])=>p.uid).filter(Boolean));
    const unlinkedMembers = activeMembers(group).filter(([key])=>!linked.has(key)).map(([uid,m])=>({uid,name:m.name}));
    return { ...base, teacher: true, unlinkedMembers, archivedPlans: historyRows(care).map(([id,h])=>({id,title:h.plan.title,start:h.plan.start,endedAt:h.endedAt,total:planParts(h.plan).length})), books: BOOKS, date: day, marks: obj(care.days?.[day]),
      days: daysOf(care).slice(-12).reverse().map((d) => { const v = Object.values(care.days[d]); return { date: d, here: v.filter((m) => m !== 'away').length, total: v.length }; }),
      people: people.map(([pid, p]) => {
        const done = plan ? doneList(care, pid, plan.parts.length) : [];
        return { id: pid, name: p.name, linked: Boolean(p.uid), ...attendance(care, pid), done: done.length, now: plan ? done.includes(plan.now) : false };
      }).sort((a, b) => a.name.localeCompare(b.name, 'ko')) };
  }
  function personIn(care, value) {
    const pid = id(value);
    if (!own(care.people, pid)) bad('명단에서 찾지 못했습니다.', 'not-found');
    return pid;
  }
  function dropPerson(updates, gid, care, pid) {
    updates[`${root(gid)}/people/${pid}`] = null;
    updates[`${root(gid)}/done/${pid}`] = null;
    for (const date of allDays(care)) if (care.days[date][pid]) updates[`${root(gid)}/days/${date}/${pid}`] = null;
    for (const [key,h] of Object.entries(obj(care.history))) if (h.done?.[pid]) updates[`${root(gid)}/history/${key}/done/${pid}`] = null;
    if (care.people[pid].link) updates[`youthCareLinks/${care.people[pid].link}`] = null;
  }
  async function mark(gid, pid, plan, d, linkKey = null) {
    if (!plan) bad('아직 읽기표가 없습니다.', 'failed-precondition');
    const index = Number(d.index);
    if (!Number.isInteger(index) || index < 0 || index >= planParts(plan).length) bad('읽은 분량을 확인해주세요.');
    const saved = await ref(root(gid)).transaction(raw => {
      if (raw === null) return null; // 서버에 기존 값이 있으면 트랜잭션이 다시 실행됩니다.
      const care = obj(raw), current = care.plan, person = own(care.people,pid);
      if (!person || !current || d.start !== current.start || d.title !== current.title ||
          (current.revision && d.revision !== current.revision) ||
          (linkKey && (person.link !== linkKey || (person.linkExpiresAt || LEGACY_LINK_DEADLINE) <= Date.now())) ||
          index >= planParts(current).length) return undefined;
      const done = {...obj(care.done)}, mine = {...obj(done[pid])};
      if (d.on === false) delete mine['d'+index]; else mine['d'+index] = true;
      done[pid] = mine;
      return {...care,done};
    },undefined,false);
    if (!saved.committed || !saved.snapshot.child('people/'+pid).exists()) bad('읽기표 또는 개인 링크가 바뀌었습니다. 다시 열어주세요.','failed-precondition');
  }

  async function action(uid, name, d) {
    if (name === 'careView') return view(uid, d.groupId, d.date);
    if (name === 'careRead' && !d.person) {
      const { gid, me } = await groupFor(uid, d.groupId), care = await careOf(gid);
      let pid = Object.keys(obj(care.people)).find((key) => care.people[key].uid === uid);
      if (!care.plan) bad('아직 읽기표가 없습니다.', 'failed-precondition');
      if (!pid) {
        if (Object.keys(obj(care.people)).length >= MAX_PEOPLE) bad('명단이 가득 찼습니다. 리더에게 알려주세요.', 'resource-exhausted');
        pid = 'm' + hash(gid + uid).slice(0, 20); // 두 번 눌러도 한 사람만 생깁니다.
        await ref(`${root(gid)}/people/${pid}`).set({ name: me.name, uid, at: Date.now() });
      }
      await mark(gid, pid, care.plan, d);
      return view(uid, gid);
    }
    const { gid, group } = await groupFor(uid, d.groupId, true), care = await careOf(gid), updates = {};
    const people = Object.entries(obj(care.people));
    switch (name) {
      case 'careAdd': {
        if (d.confirmed !== true) bad('명단 등록에 필요한 동의를 확인해주세요.','failed-precondition');
        const names = [...new Set(String(d.names ?? '').split(/[\n,]/).map((s) => s.trim()).filter(Boolean))].map((s) => text(s, 1, 20, '이름'));
        const known = new Set(people.map(([, p]) => p.name)), fresh = names.filter((n) => !known.has(n));
        if (!names.length) bad('이름을 적어주세요.');
        if (!fresh.length) bad('이미 명단에 있는 이름입니다. 이름이 같으면 "하늘B"처럼 구분해주세요.', 'already-exists');
        if (people.length + fresh.length > MAX_PEOPLE) bad('명단은 200명까지 넣을 수 있습니다.', 'resource-exhausted');
        for (const n of fresh) updates[`${root(gid)}/people/${ref(root(gid)).push().key}`] = { name: n, at: Date.now() };
        break;
      }
      case 'careImport': {
        // 이름만으로 자동 연결하지 않습니다. 기존 명단 연결은 리더가 확인한 ID만 허용합니다.
        const matches = obj(d.matches), linked = new Set(people.map(([, p]) => p.uid).filter(Boolean)), used = new Set();
        const fresh = activeMembers(group).filter(([key]) => !linked.has(key));
        if (!fresh.length) bad('모든 멤버가 이미 명단에 있습니다.', 'already-exists');
        let count = people.length;
        for (const [key, m] of fresh) {
          const pid = matches[key];
          if (pid) {
            const existing = own(care.people,id(pid));
            if (!existing || existing.uid || used.has(pid)) bad('연결할 명단을 다시 확인해주세요.','failed-precondition');
            used.add(pid); updates[`${root(gid)}/people/${pid}/uid`] = key;
          } else {
            count += 1; updates[`${root(gid)}/people/m${hash(gid + key).slice(0, 20)}`] = { name: m.name, uid: key, at: Date.now() };
          }
        }
        if (count > MAX_PEOPLE) bad('명단은 200명까지 넣을 수 있습니다.', 'resource-exhausted');
        break;
      }
      case 'careRename': updates[`${root(gid)}/people/${personIn(care, d.person)}/name`] = text(d.name, 1, 20, '이름'); break;
      case 'careRemove': dropPerson(updates, gid, care, personIn(care, d.person)); break;
      case 'careAttend': {
        const date = attendDate(d.date), marks = Object.entries(obj(d.marks));
        if (!marks.length || marks.length > MAX_PEOPLE) bad('출석을 표시해주세요.');
        for (const [pid, value] of marks) {
          if (value !== null && !MARKS.includes(value)) bad('출석 표시를 확인해주세요.');
          updates[`${root(gid)}/days/${date}/${personIn(care, pid)}`] = value;
        }
        const old = new Date(Date.parse(today()) - KEEP_DAYS * DAY).toISOString().slice(0, 10);
        for (const day of allDays(care)) if (day < old) updates[`${root(gid)}/days/${day}`] = null;
        break;
      }
      case 'careClearDay': updates[`${root(gid)}/days/${attendDate(d.date)}`] = null; break;
      case 'carePlan': {
        const from = BOOKS.indexOf(d.from), to = BOOKS.indexOf(d.to), perDay = Number(d.perDay), start = dateOf(d.start);
        if (from < 0 || to < from) bad('읽을 책의 처음과 끝을 확인해주세요.');
        if (!Number.isInteger(perDay) || perDay < 1 || perDay > 10) bad('하루 1~10장으로 정해주세요.');
        if (Math.abs(Date.parse(start) - Date.parse(today())) > KEEP_DAYS * DAY) bad('시작하는 날을 확인해주세요.');
        await changePlan(gid,{ revision:crypto.randomUUID(), title: text(d.title, 2, 40, '읽기표 이름'), from: d.from, to: d.to, perDay, start });
        return view(uid,gid);
      }
      case 'carePlanEnd': await changePlan(gid,null); return view(uid,gid);
      case 'carePerson': { const pid = personIn(care, d.person), plan = planView(care.plan); return { ...personView(care, pid, plan), plan, today: today() }; }
      case 'careRead': { const pid = personIn(care, d.person); await mark(gid, pid, care.plan, d); const next = await careOf(gid), plan = planView(next.plan); return { ...personView(next, pid, plan), plan, today: today() }; }
      case 'careLink': {
        const pid = personIn(care, d.person), token = crypto.randomBytes(24).toString('base64url'), key = hash(token);
        if (care.people[pid].link) updates[`youthCareLinks/${care.people[pid].link}`] = null;
        const expiresAt = Date.now() + LINK_DAYS * DAY;
        updates[`youthCareLinks/${key}`] = { gid, pid, expiresAt };
        updates[`${root(gid)}/people/${pid}/link`] = key;
        updates[`${root(gid)}/people/${pid}/linkExpiresAt`] = expiresAt;
        await ref('/').update(updates);
        return { name: care.people[pid].name, expiresAt, url: READ_URL + token, image: await QRCode.toDataURL(READ_URL + token, { width: 480, margin: 2 }) };
      }
      case 'careRevokeLink': {
        const pid = personIn(care,d.person), person = care.people[pid];
        if (person.link) updates[`youthCareLinks/${person.link}`] = null;
        updates[`${root(gid)}/people/${pid}/link`] = null;
        updates[`${root(gid)}/people/${pid}/linkExpiresAt`] = null;
        await ref('/').update(updates);
        const next = await careOf(gid), plan = planView(next.plan);
        return {...personView(next,pid,plan),plan,today:today()};
      }
      default: bad('지원하지 않는 요청입니다.');
    }
    await ref('/').update(updates);
    return view(uid, gid, name === 'careAttend' || name === 'careClearDay' ? d.date : '');
  }
  /** 가입하지 않은 사람이 개인 링크로 자기 읽기표만 보고 표시합니다. */
  async function guest(name, d) {
    const token = String(d.token ?? '');
    const key = hash(token), link = /^[-A-Za-z0-9_]{32}$/.test(token) ? await read(`youthCareLinks/${key}`) : null;
    const [care, groupName] = link ? await Promise.all([careOf(link.gid), read(`youthGroups/${link.gid}/name`)]) : [{}, ''];
    const personRecord = own(care.people, link?.pid);
    if (!personRecord || !groupName || personRecord.link !== key || (link.expiresAt || LEGACY_LINK_DEADLINE) <= Date.now()) bad('링크가 바뀌었거나 끝났습니다. 리더에게 새 링크를 받아주세요.', 'not-found');
    if (name === 'readMark') { await mark(link.gid, link.pid, care.plan, d, key); care.done = await read(`${root(link.gid)}/done`); }
    const plan = planView(care.plan), { name: person, done } = personView(care, link.pid, plan);
    return { group: groupName, name: person, plan, done, today: today() };
  }
  return {
    action, guest,
    async collectAll(updates, gid) {
      for (const p of Object.values(obj(await read(`${root(gid)}/people`)))) if (p.link) updates[`youthCareLinks/${p.link}`] = null;
      updates[root(gid)] = null;
    },
    async collectMember(updates, gid, uid) {
      const care = await careOf(gid);
      for (const [pid, p] of Object.entries(obj(care.people))) if (p.uid === uid) dropPerson(updates, gid, care, pid);
    }
  };
};
