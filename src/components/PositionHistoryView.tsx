import React, { useMemo, useState } from 'react';
import { History, ArrowLeft, Search, Clock, RotateCcw, CheckCircle2, CircleDot, Download } from 'lucide-react';
import { PipelineTicket, ZoneType, JobPosition } from '../types/pipeline';
import { ZONE_LABEL, STATUS_LABEL } from '../data/pipelineSeed';
import { buildTimeline, summarize, type TimelineEntry } from '../lib/history';
import { positionLabel } from '../lib/assessment';
import { formatDate, nowISO } from '../lib/date';
import { downloadCsv } from '../lib/csv';

interface PositionHistoryViewProps {
  tickets: PipelineTicket[];
  positions: JobPosition[];
}

const fa = (n: number) => n.toLocaleString('fa-IR');
const days = (n: number | null) => (n === null ? '—' : `${fa(n)} روز`);

type Row = { t: PipelineTicket; timeline: TimelineEntry[]; summary: ReturnType<typeof summarize> };

const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');
const today = () => nowISO().slice(0, 10);

function exportSummary(rows: Row[], positions: JobPosition[]) {
  const header = [
    'شناسه', 'بخش', 'زون', 'شعبه', 'درخواست‌دهنده', 'کاندیدا', 'وضعیت فعلی',
    'تاریخ باز شدن', 'تاریخ باز شدن (میلادی)', 'تاریخ تحویل به عملیات', 'تاریخ تحویل (میلادی)',
    'کل زمان (روز)', 'برگشت به HR', 'بازآموزی',
    ...rows[0]?.summary.phases.map(p => `${p.label} (روز)`) ?? [],
  ];
  const body = rows.map(({ t, timeline, summary }) => {
    const handover = [...timeline].reverse().find(e => e.kind === 'handover');
    return [
      t.id, positionLabel(positions, t.position), ZONE_LABEL[t.zone], t.location, t.requestedBy,
      t.hr?.candidateName ?? '', STATUS_LABEL[t.status],
      formatDate(timeline[0]?.date), isoDay(summary.openedAt),
      summary.closed ? formatDate(handover?.date) : '', isoDay(summary.handedOverAt),
      summary.leadDays ?? '', summary.returns, summary.retrains,
      ...summary.phases.map(p => p.days ?? ''),
    ];
  });
  downloadCsv(`position-history-summary-${today()}.csv`, [header, ...body]);
}

function exportEvents(rows: Row[], positions: JobPosition[], name = `position-history-events-${today()}.csv`) {
  const header = ['شناسه', 'بخش', 'زون', 'شعبه', 'ردیف', 'رویداد', 'تاریخ', 'تاریخ (میلادی)', 'فاصله از رویداد قبل (روز)', 'توضیح', 'ثبت توسط'];
  const body = rows.flatMap(({ t, timeline }) =>
    timeline.map((e, i) => [
      t.id, positionLabel(positions, t.position), ZONE_LABEL[t.zone], t.location, i + 1,
      e.label, e.date ? formatDate(e.date) : '', isoDay(e.at), e.gapDays ?? '', e.detail ?? '', e.by ?? '',
    ])
  );
  downloadCsv(name, [header, ...body]);
}

const DOT: Record<TimelineEntry['tone'], string> = {
  neutral: 'bg-[#F5A623] border-[#F5A623]',
  good: 'bg-emerald-500 border-emerald-500',
  bad: 'bg-rose-500 border-rose-500',
  warn: 'bg-amber-400 border-amber-400',
};

const LABEL_TONE: Record<TimelineEntry['tone'], string> = {
  neutral: 'text-[#1A1B1F]',
  good: 'text-emerald-800',
  bad: 'text-rose-700',
  warn: 'text-amber-800',
};

export const PositionHistoryView: React.FC<PositionHistoryViewProps> = ({ tickets, positions }) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [zone, setZone] = useState<ZoneType | ''>('');
  const [state, setState] = useState<'all' | 'open' | 'closed'>('all');

  const rows: Row[] = useMemo(
    () =>
      tickets.map(t => {
        const timeline = buildTimeline(t);
        return { t, timeline, summary: summarize(t, timeline) };
      }),
    [tickets]
  );

  const filtered = rows.filter(({ t, summary }) => {
    if (zone && t.zone !== zone) return false;
    if (state === 'open' && summary.closed) return false;
    if (state === 'closed' && !summary.closed) return false;
    const q = search.trim();
    if (!q) return true;
    return [t.location, t.requestedBy, t.hr?.candidateName, positionLabel(positions, t.position)]
      .some(v => v?.includes(q));
  });

  const closedRows = rows.filter(r => r.summary.closed && r.summary.leadDays !== null);
  const avgLead = closedRows.length
    ? Math.round(closedRows.reduce((s, r) => s + (r.summary.leadDays ?? 0), 0) / closedRows.length)
    : null;

  const selected = rows.find(r => r.t.id === selectedId);

  // ---------- Detail ----------
  if (selected) {
    const { t, timeline, summary } = selected;
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3">
        <button
          onClick={() => setSelectedId(null)}
          className="text-xs text-[#524534] hover:text-[#835500] font-bold flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>بازگشت به فهرست پوزیشن‌ها</span>
        </button>
        <button
          onClick={() => exportEvents([selected], positions, `position-${t.id}-history.csv`)}
          className="md-btn-secondary text-xs flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" />
          <span>خروجی CSV این پوزیشن</span>
        </button>
        </div>

        <div className="bg-white border border-[#E3E2E7] rounded-3xl p-6 shadow-xs space-y-4">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-black text-[#1A1B1F]">
                {positionLabel(positions, t.position)} — {t.location}
              </h2>
              <p className="text-xs text-[#524534] mt-1">
                {ZONE_LABEL[t.zone]} · درخواست‌دهنده: {t.requestedBy} · کاندیدای فعلی: {t.hr?.candidateName || '—'}
              </p>
            </div>
            <span className={`pl-tag ${summary.closed ? 'good' : 'warn'} self-start`}>{STATUS_LABEL[t.status]}</span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div className="bg-[#FAF8FE] border border-[#E3E2E7] rounded-2xl p-3">
              <span className="text-[#524534] block mb-1">تاریخ باز شدن</span>
              <b className="text-[#1A1B1F]">{formatDate(timeline[0]?.date)}</b>
            </div>
            <div className="bg-[#FAF8FE] border border-[#E3E2E7] rounded-2xl p-3">
              <span className="text-[#524534] block mb-1">تاریخ تحویل به عملیات</span>
              <b className="text-[#1A1B1F]">
                {summary.closed ? formatDate([...timeline].reverse().find(e => e.kind === 'handover')?.date) : 'هنوز تحویل نشده'}
              </b>
            </div>
            <div className="bg-[#FAF8FE] border border-[#E3E2E7] rounded-2xl p-3">
              <span className="text-[#524534] block mb-1">{summary.closed ? 'کل زمان فرایند' : 'مدت باز بودن تا امروز'}</span>
              <b className="text-[#835500] text-sm">{days(summary.leadDays)}</b>
            </div>
            <div className="bg-[#FAF8FE] border border-[#E3E2E7] rounded-2xl p-3">
              <span className="text-[#524534] block mb-1">برگشت به HR / بازآموزی</span>
              <b className="text-[#1A1B1F]">{fa(summary.returns)} / {fa(summary.retrains)}</b>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-[11px]">
            {summary.phases.map(p => (
              <span key={p.label} className="bg-white border border-[#E3E2E7] rounded-full px-3 py-1 text-[#524534]">
                {p.label}: <b className="text-[#1A1B1F]">{days(p.days)}</b>
              </span>
            ))}
          </div>
        </div>

        <div className="bg-white border border-[#E3E2E7] rounded-3xl p-6 shadow-xs">
          <h3 className="text-sm font-bold text-[#1A1B1F] mb-5 flex items-center gap-2">
            <History className="w-4 h-4 text-[#F5A623]" />
            <span>مراحل فرایند از باز شدن تا تحویل</span>
          </h3>

          <ol className="relative border-r-2 border-[#E3E2E7] mr-2 space-y-5">
            {timeline.map(e => (
              <li key={e.key} className="relative pr-6">
                <span className={`absolute -right-[7px] top-1 w-3 h-3 rounded-full border-2 ${DOT[e.tone]}`} />
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <b className={`text-xs ${LABEL_TONE[e.tone]}`}>{e.label}</b>
                  <span className="text-[11px] text-[#524534] flex items-center gap-2 shrink-0">
                    {e.gapDays !== undefined && (
                      <span className="bg-[#F4F3F8] rounded-full px-2 py-0.5 font-bold">+{days(e.gapDays)}</span>
                    )}
                    <span className="font-mono">{e.date ? formatDate(e.date) : 'تاریخ ثبت نشده'}</span>
                  </span>
                </div>
                {(e.detail || e.by) && (
                  <p className="text-[11px] text-[#524534] mt-1">
                    {e.detail}
                    {e.detail && e.by && ' · '}
                    {e.by && `ثبت توسط ${e.by}`}
                  </p>
                )}
              </li>
            ))}
          </ol>

          {!t.history?.some(e => e.type === 'opened') && (
            <p className="text-[11px] text-[#857462] mt-6 border-t border-[#E3E2E7] pt-3">
              این پوزیشن قبل از فعال شدن ثبت خودکار تاریخچه ایجاد شده؛ مراحل اولیه از تاریخ‌های ثبت‌شده در پرونده بازسازی شده‌اند
              و ممکن است بعضی تاریخ‌ها موجود نباشند.
            </p>
          )}
        </div>
      </div>
    );
  }

  // ---------- List ----------
  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E3E2E7] rounded-3xl p-6 sm:p-8 shadow-xs">
        <div className="flex items-center gap-2 mb-2">
          <History className="w-5 h-5 text-[#835500]" />
          <span className="text-xs font-bold text-[#835500]">Talent Pipeline</span>
        </div>
        <h1 className="text-2xl font-black text-[#1A1B1F] mb-1">تاریخچه پوزیشن‌ها</h1>
        <p className="text-xs text-[#524534]">
          مسیر کامل هر پوزیشن از تاریخ باز شدن درخواست تا تحویل نیرو به عملیات، همراه با مدت هر مرحله، برگشت‌ها و بازآموزی‌ها
        </p>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-6 text-xs">
          <div className="bg-[#FAF8FE] p-4 rounded-2xl border border-[#E3E2E7]">
            <span className="text-[#524534] block mb-1">کل پوزیشن‌ها</span>
            <b className="text-lg text-[#1A1B1F]">{fa(rows.length)}</b>
          </div>
          <div className="bg-[#FAF8FE] p-4 rounded-2xl border border-[#E3E2E7]">
            <span className="text-[#524534] block mb-1">باز (در جریان)</span>
            <b className="text-lg text-[#835500]">{fa(rows.length - rows.filter(r => r.summary.closed).length)}</b>
          </div>
          <div className="bg-[#FAF8FE] p-4 rounded-2xl border border-[#E3E2E7]">
            <span className="text-[#524534] block mb-1">تحویل‌شده به عملیات</span>
            <b className="text-lg text-emerald-700">{fa(rows.filter(r => r.summary.closed).length)}</b>
          </div>
          <div className="bg-[#FAF8FE] p-4 rounded-2xl border border-[#E3E2E7]">
            <span className="text-[#524534] block mb-1">میانگین زمان باز شدن تا تحویل</span>
            <b className="text-lg text-[#1A1B1F]">{days(avgLead)}</b>
          </div>
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-3 text-xs">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#857462] absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="جستجو در شعبه، کاندیدا، بخش یا درخواست‌دهنده..."
            className="w-full md-input pr-9"
          />
        </div>
        <select value={zone} onChange={e => setZone(e.target.value as ZoneType | '')} className="md-input md:w-40">
          <option value="">همه زون‌ها</option>
          {(['hub', 'superhub', 'irancell'] as ZoneType[]).map(z => (
            <option key={z} value={z}>{ZONE_LABEL[z]}</option>
          ))}
        </select>
        <select value={state} onChange={e => setState(e.target.value as typeof state)} className="md-input md:w-44">
          <option value="all">همه وضعیت‌ها</option>
          <option value="open">باز (در جریان)</option>
          <option value="closed">تحویل‌شده</option>
        </select>
        <button
          disabled={filtered.length === 0}
          onClick={() => exportSummary(filtered, positions)}
          className="md-btn-secondary text-xs flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          title="یک ردیف برای هر پوزیشن (با همین فیلترها)"
        >
          <Download className="w-3.5 h-3.5" />
          <span>خروجی CSV خلاصه</span>
        </button>
        <button
          disabled={filtered.length === 0}
          onClick={() => exportEvents(filtered, positions)}
          className="md-btn-secondary text-xs flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          title="یک ردیف برای هر رویداد از تاریخچه (با همین فیلترها)"
        >
          <Download className="w-3.5 h-3.5" />
          <span>خروجی CSV همه رویدادها</span>
        </button>
      </div>

      <div className="space-y-3">
        {filtered.length === 0 && (
          <div className="bg-white border border-[#E3E2E7] rounded-3xl text-center py-12 text-[#524534] text-xs">
            پوزیشنی با این فیلترها پیدا نشد.
          </div>
        )}
        {filtered.map(({ t, timeline, summary }) => (
          <div
            key={t.id}
            onClick={() => setSelectedId(t.id)}
            className="bg-white hover:bg-[#FAF8FE] p-4 rounded-2xl border border-[#E3E2E7] hover:border-[#F5A623] cursor-pointer transition-all shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-sm text-[#1A1B1F]">{positionLabel(positions, t.position)}</span>
                <span className="text-xs text-[#524534]">· {ZONE_LABEL[t.zone]} · {t.location}</span>
              </div>
              <div className="text-[11px] text-[#524534] mt-1 flex flex-wrap gap-x-4 gap-y-1">
                <span>باز شدن: {formatDate(timeline[0]?.date)}</span>
                <span>کاندیدا: {t.hr?.candidateName || '—'}</span>
                <span>{fa(timeline.length)} رویداد</span>
                {summary.returns > 0 && (
                  <span className="text-rose-700 flex items-center gap-1">
                    <RotateCcw className="w-3 h-3" /> {fa(summary.returns)} برگشت
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] text-[#524534] flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                {summary.closed ? `تحویل در ${days(summary.leadDays)}` : `باز از ${days(summary.leadDays)} پیش`}
              </span>
              <span className={`pl-tag ${summary.closed ? 'good' : ''} flex items-center gap-1`}>
                {summary.closed ? <CheckCircle2 className="w-3 h-3" /> : <CircleDot className="w-3 h-3" />}
                {STATUS_LABEL[t.status]}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
