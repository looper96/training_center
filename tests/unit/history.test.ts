import { describe, expect, it } from 'vitest';
import { daysBetween, parseDate } from '../../src/lib/date';
import { buildTimeline, diffTicketEvents, summarize } from '../../src/lib/history';
import type { PipelineTicket } from '../../src/types/pipeline';

const ticket = (over: Partial<PipelineTicket> = {}): PipelineTicket => ({
  id: 't1',
  zone: 'hub',
  location: 'هاب ۳',
  requiredSkills: [],
  requestedBy: 'ops',
  requestDate: '2026-01-01T08:00:00.000Z',
  status: 'requested',
  hrSeen: false,
  returnHistory: [],
  hr: null,
  tc: null,
  ...over,
});

const tc = (over: Partial<NonNullable<PipelineTicket['tc']>> = {}): NonNullable<PipelineTicket['tc']> => ({
  mentor: 'm', interviewDate: null, docsReceived: true, initialReview: 'approved', initialReviewNote: '',
  assignedModules: [], evalAttempts: 0, evalDecision: null, evalProgress: {}, outcome: null, ...over,
});

describe('parseDate', () => {
  it('parses ISO and Jalali dates (Latin or Persian digits)', () => {
    expect(parseDate('2026-03-21T10:00:00Z')?.toISOString()).toBe('2026-03-21T10:00:00.000Z');
    expect(parseDate('1405/01/01')?.toISOString().slice(0, 10)).toBe('2026-03-21');
    expect(parseDate('۱۴۰۴/۰۶/۰۱')?.toISOString().slice(0, 10)).toBe('2025-08-23');
    expect(parseDate('هفته ۳۴')).toBeNull();
    expect(daysBetween(parseDate('1404/06/01')!, parseDate('1404/06/11')!)).toBe(10);
  });
});

describe('diffTicketEvents', () => {
  it('records status moves, HR candidate, evaluation results and ops confirmation', () => {
    const prev = ticket({ status: 'evaluation', hr: { candidateName: 'سارا', interviewDate: '', tcEntryDate: '', selfDeclaredTech: '' }, tc: tc() });
    const next = {
      ...prev,
      status: 'handover' as const,
      tc: tc({ evalProgress: { c2: { pass: true, score: 90 } }, outcome: { type: 'handover', date: 'x', buddy: '', opsConfirmed: true, opsConfirmedDate: 'x', report: { visits: 0, nonConformities: 0 } } }),
    };
    const ev = diffTicketEvents(prev, next, 'admin', '2026-02-01T00:00:00Z');
    expect(ev.map(e => e.type)).toEqual(['eval', 'status', 'ops_confirmed']);
    expect(ev[0]).toMatchObject({ stage: 'c2', pass: true });
    expect(ev[1]).toMatchObject({ from: 'evaluation', status: 'handover', candidate: 'سارا', by: 'admin' });
  });

  it('keeps the return reason and records nothing for unrelated edits', () => {
    const prev = ticket({ status: 'training', tc: tc() });
    const back = { ...prev, status: 'requested' as const, returnHistory: [{ date: 'd', reason: 'رد در بررسی', by: 'TC', name: 'x' }], tc: null };
    expect(diffTicketEvents(prev, back, 'u', 'd')[0]).toMatchObject({ status: 'requested', note: 'رد در بررسی' });
    expect(diffTicketEvents(prev, { ...prev, hrSeen: true }, 'u', 'd')).toEqual([]);
  });
});

describe('buildTimeline / summarize', () => {
  it('uses the recorded history and measures opened → handover', () => {
    const t = ticket({
      status: 'handover',
      history: [
        { type: 'opened', date: '2026-01-01T08:00:00Z' },
        { type: 'status', from: 'requested', status: 'referred_to_training', date: '2026-01-05T08:00:00Z' },
        { type: 'status', from: 'referred_to_training', status: 'training', date: '2026-01-07T08:00:00Z' },
        { type: 'status', from: 'training', status: 'evaluation', date: '2026-01-10T08:00:00Z' },
        { type: 'status', from: 'evaluation', status: 'training', date: '2026-01-11T08:00:00Z' },
        { type: 'status', from: 'training', status: 'evaluation', date: '2026-01-14T08:00:00Z' },
        { type: 'status', from: 'evaluation', status: 'handover', date: '2026-01-15T08:00:00Z' },
      ],
    });
    const tl = buildTimeline(t);
    expect(tl.map(e => e.kind)).toEqual(['opened', 'referred', 'training', 'evaluation', 'retrain', 'evaluation', 'handover']);
    expect(tl[1].gapDays).toBe(4);
    const s = summarize(t, tl);
    expect(s).toMatchObject({ closed: true, leadDays: 14, retrains: 1, returns: 0 });
    expect(s.phases.map(p => p.days)).toEqual([4, 2, 7, 1]);
  });

  it('rebuilds older tickets from their stored dates', () => {
    const t = ticket({
      requestDate: '1404/04/10',
      status: 'handover',
      returnHistory: [{ date: '1404/04/15', reason: 'انصراف', by: 'HR', name: 'قبلی' }],
      hr: { candidateName: 'رضا', interviewDate: '1404/04/18', tcEntryDate: '1404/04/20', selfDeclaredTech: '' },
      tc: tc({ classStartDate: '1404/04/21', outcome: { type: 'handover', date: '1404/04/25', buddy: '', opsConfirmed: false, opsConfirmedDate: null, report: { visits: 0, nonConformities: 0 } } }),
    });
    const tl = buildTimeline(t);
    expect(tl.map(e => e.kind)).toEqual(['opened', 'returned', 'hr', 'referred', 'training', 'evaluation', 'handover']);
    expect(summarize(t, tl).leadDays).toBe(15);
  });

  it('counts an open position up to today', () => {
    const t = ticket({ history: [{ type: 'opened', date: '2026-01-01T00:00:00Z' }] });
    const s = summarize(t, buildTimeline(t), new Date('2026-01-11T00:00:00Z'));
    expect(s).toMatchObject({ closed: false, leadDays: 10 });
  });
});

describe('older tickets that start recording later', () => {
  it('does not repeat a stage that was recorded after the rebuild point', () => {
    const t = ticket({
      requestDate: '1404/05/10',
      status: 'evaluation',
      hr: { candidateName: 'حسین', interviewDate: '1404/05/14', tcEntryDate: '1404/05/18', selfDeclaredTech: '' },
      tc: tc({ classStartDate: '1404/05/18' }),
      history: [{ type: 'status', from: 'training', status: 'evaluation', date: '2026-11-28T10:00:00Z' }],
    });
    expect(buildTimeline(t).map(e => e.kind)).toEqual(['opened', 'hr', 'referred', 'training', 'evaluation']);
    expect(buildTimeline(t).filter(e => e.kind === 'evaluation')[0].at).not.toBeNull();
  });
});

describe('HR candidate recorded after the rebuild point', () => {
  it('is not shown twice', () => {
    const t = ticket({
      status: 'training',
      hr: { candidateName: 'رضا', interviewDate: '', tcEntryDate: '', selfDeclaredTech: '' },
      tc: tc(),
      history: [
        { type: 'hr_saved', candidate: 'رضا', date: '2026-11-28T10:00:00Z' },
        { type: 'status', from: 'requested', status: 'training', date: '2026-11-28T10:00:00Z' },
      ],
    });
    expect(buildTimeline(t).map(e => e.kind)).toEqual(['opened', 'hr', 'training']);
  });
});
