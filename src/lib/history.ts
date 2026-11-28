import { daysBetween, parseDate } from './date';
import type { PipelineTicket, TicketEvent, TicketStatus } from '../types/pipeline';

/**
 * Position (ticket) history: events are appended on every save, and tickets created
 * before recording existed get a timeline rebuilt from the dates already stored on them.
 */

const STATUS_ORDER: TicketStatus[] = ['requested', 'referred_to_training', 'training', 'evaluation', 'handover'];
const statusIndex = (s: TicketStatus | undefined) => (s ? STATUS_ORDER.indexOf(s) : -1);

const EVAL_STAGE_LABEL: Record<string, string> = {
  c2: 'C2 آزمون دانش',
  c3: 'C3 چک‌لیست عملی',
  c4: 'C4 مصاحبه صلاحیت',
  c5: 'C5 شبیه‌سازی پیک',
  c6: 'C6 فرم نهایی صلاحیت',
  c7: 'C7 پروتکل تحویل',
  c8: 'C8 پایش پس از تحویل',
};

/** Events describing what changed between two versions of a ticket. */
export function diffTicketEvents(
  prev: PipelineTicket | undefined,
  next: PipelineTicket,
  by: string | undefined,
  date: string
): TicketEvent[] {
  if (!prev) return [];
  const events: TicketEvent[] = [];
  const candidate = next.hr?.candidateName || prev.hr?.candidateName || undefined;

  if (next.hr?.candidateName && next.hr.candidateName !== prev.hr?.candidateName) {
    events.push({
      type: 'hr_saved',
      date,
      by,
      candidate: next.hr.candidateName,
      note: next.hr.interviewDate ? `تاریخ مصاحبه: ${next.hr.interviewDate}` : undefined,
    });
  }

  const prevEval = prev.tc?.evalProgress ?? {};
  for (const [stage, result] of Object.entries(next.tc?.evalProgress ?? {})) {
    if (JSON.stringify(result) !== JSON.stringify(prevEval[stage])) {
      events.push({ type: 'eval', date, by, stage, pass: Boolean((result as any)?.pass), candidate });
    }
  }

  if (next.status !== prev.status) {
    const returned = next.returnHistory?.length > (prev.returnHistory?.length ?? 0);
    events.push({
      type: 'status',
      date,
      by,
      from: prev.status,
      status: next.status,
      candidate,
      note: returned ? next.returnHistory[next.returnHistory.length - 1].reason : undefined,
    });
  }

  if (next.tc?.outcome?.opsConfirmed && !prev.tc?.outcome?.opsConfirmed) {
    events.push({ type: 'ops_confirmed', date, by, candidate });
  }
  return events;
}

export type TimelineKind =
  | 'opened'
  | 'hr'
  | 'referred'
  | 'training'
  | 'retrain'
  | 'evaluation'
  | 'eval'
  | 'handover'
  | 'ops'
  | 'returned'
  | 'status';

export interface TimelineEntry {
  key: string;
  kind: TimelineKind;
  label: string;
  /** The date as stored (ISO or typed Persian date); null when unknown. */
  date: string | null;
  at: Date | null;
  detail?: string;
  by?: string;
  tone: 'neutral' | 'good' | 'bad' | 'warn';
  /** Days since the previous dated entry. */
  gapDays?: number;
}

function statusEntry(e: TicketEvent, i: number): TimelineEntry {
  const base = { key: `e${i}`, date: e.date, at: parseDate(e.date), by: e.by };
  const who = e.candidate ? ` — ${e.candidate}` : '';
  if (e.status === 'requested') {
    return { ...base, kind: 'returned', label: `عودت پرونده به HR${who}`, detail: e.note, tone: 'bad' };
  }
  if (e.status === 'referred_to_training') {
    return { ...base, kind: 'referred', label: `ارجاع از HR به Training Center${who}`, tone: 'neutral' };
  }
  if (e.status === 'training') {
    return statusIndex(e.from) > statusIndex('training')
      ? { ...base, kind: 'retrain', label: `بازگشت به آموزش (بازآموزی)${who}`, tone: 'warn' }
      : { ...base, kind: 'training', label: `شروع دوره آموزش${who}`, tone: 'neutral' };
  }
  if (e.status === 'evaluation') {
    return { ...base, kind: 'evaluation', label: `ورود به مرحله ارزیابی${who}`, tone: 'neutral' };
  }
  if (e.status === 'handover') {
    return { ...base, kind: 'handover', label: `تحویل به عملیات${who}`, tone: 'good' };
  }
  return { ...base, kind: 'status', label: `تغییر وضعیت${who}`, tone: 'neutral' };
}

function eventEntry(e: TicketEvent, i: number): TimelineEntry {
  const base = { key: `e${i}`, date: e.date, at: parseDate(e.date), by: e.by };
  switch (e.type) {
    case 'opened':
      return { ...base, kind: 'opened', label: 'باز شدن پوزیشن (ثبت درخواست نیرو)', detail: e.note, tone: 'neutral' };
    case 'hr_saved':
      return { ...base, kind: 'hr', label: `معرفی کاندیدا توسط HR — ${e.candidate ?? ''}`, detail: e.note, tone: 'neutral' };
    case 'eval':
      return {
        ...base,
        kind: 'eval',
        label: `ثبت نتیجه ${EVAL_STAGE_LABEL[e.stage ?? ''] ?? e.stage}: ${e.pass ? 'قبول' : 'مردود'}`,
        tone: e.pass ? 'good' : 'bad',
      };
    case 'ops_confirmed':
      return { ...base, kind: 'ops', label: 'تأیید دریافت نیرو توسط عملیات', tone: 'good' };
    default:
      return statusEntry(e, i);
  }
}

/**
 * Timeline rebuilt from the date fields of a ticket that has no recorded `opened` event.
 * It stops at the stage the ticket was in when recording began, so recorded events are not repeated.
 */
function legacyEntries(t: PipelineTicket): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  const add = (kind: TimelineKind, label: string, date: string | null | undefined, tone: TimelineEntry['tone'], detail?: string) =>
    out.push({ key: `l${out.length}`, kind, label, date: date || null, at: parseDate(date), tone, detail });
  const recorded = t.history ?? [];
  const firstMove = recorded.find(e => e.type === 'status');
  // After a recorded return to HR, the HR/TC fields belong to a later candidate: only rebuild the opening.
  const returnedSince = recorded.some(e => e.type === 'status' && e.status === 'requested');
  const idx = returnedSince ? -1 : statusIndex(firstMove?.from ?? t.status);
  const name = t.hr?.candidateName ? ` — ${t.hr.candidateName}` : '';

  add('opened', 'باز شدن پوزیشن (ثبت درخواست نیرو)', t.requestDate, 'neutral', `درخواست‌دهنده: ${t.requestedBy}`);
  for (const r of t.returnHistory ?? []) {
    add('returned', `عودت پرونده به HR — ${r.name}`, r.date, 'bad', `${r.reason} (${r.by})`);
  }
  if (t.hr && !returnedSince && !recorded.some(e => e.type === 'hr_saved')) add('hr', `مصاحبه و معرفی کاندیدا توسط HR${name}`, t.hr.interviewDate, 'neutral');
  if (idx >= statusIndex('referred_to_training')) add('referred', `ارجاع از HR به Training Center${name}`, t.hr?.tcEntryDate, 'neutral');
  if (idx >= statusIndex('training')) add('training', `شروع دوره آموزش${name}`, t.tc?.classStartDate, 'neutral');
  if (idx >= statusIndex('evaluation')) add('evaluation', `ورود به مرحله ارزیابی${name}`, null, 'neutral');
  if (idx >= statusIndex('handover')) add('handover', `تحویل به عملیات${name}`, t.tc?.outcome?.date, 'good');
  if (idx >= statusIndex('handover') && t.tc?.outcome?.opsConfirmed && !recorded.some(e => e.type === 'ops_confirmed')) add('ops', 'تأیید دریافت نیرو توسط عملیات', t.tc.outcome.opsConfirmedDate, 'good');
  return out;
}

/** The full, ordered history of one position. */
export function buildTimeline(t: PipelineTicket): TimelineEntry[] {
  const recorded = t.history ?? [];
  const hasOpened = recorded.some(e => e.type === 'opened');
  const entries = [...(hasOpened ? [] : legacyEntries(t)), ...recorded.map(eventEntry)];

  let prev: Date | null = null;
  for (const e of entries) {
    if (!e.at) continue;
    if (prev) e.gapDays = daysBetween(prev, e.at);
    prev = e.at;
  }
  return entries;
}

export interface PhaseDuration {
  label: string;
  days: number | null;
}

export interface PositionSummary {
  openedAt: Date | null;
  handedOverAt: Date | null;
  /** Opened → handed over, or opened → today while the position is still open. */
  leadDays: number | null;
  closed: boolean;
  returns: number;
  retrains: number;
  phases: PhaseDuration[];
}

export function summarize(t: PipelineTicket, timeline: TimelineEntry[], now: Date = new Date()): PositionSummary {
  const first = (kind: TimelineKind) => timeline.find(e => e.kind === kind && e.at)?.at ?? null;
  const last = (kind: TimelineKind) => [...timeline].reverse().find(e => e.kind === kind && e.at)?.at ?? null;

  const openedAt = first('opened');
  const handedOverAt = t.status === 'handover' ? last('handover') : null;
  const end = handedOverAt ?? (t.status === 'handover' ? null : now);
  const span = (a: Date | null, b: Date | null) => (a && b ? daysBetween(a, b) : null);

  // Each phase runs from the last time it started to the next milestone of the final cycle.
  const referred = last('referred');
  const training = last('training');
  const evaluation = last('evaluation');
  return {
    openedAt,
    handedOverAt,
    leadDays: span(openedAt, end),
    closed: t.status === 'handover',
    returns: timeline.filter(e => e.kind === 'returned').length,
    retrains: timeline.filter(e => e.kind === 'retrain').length,
    phases: [
      { label: 'درخواست تا ارجاع به آموزش (HR)', days: span(openedAt, referred) },
      { label: 'ارجاع تا شروع آموزش', days: span(referred, training) },
      { label: 'آموزش تا ارزیابی', days: span(training, evaluation) },
      { label: 'ارزیابی تا تحویل', days: span(evaluation, handedOverAt) },
    ],
  };
}
