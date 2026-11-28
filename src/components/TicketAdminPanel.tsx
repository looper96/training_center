import React, { useMemo, useState } from 'react';
import { Search, Trash2, Edit3, X, Ticket, AlertTriangle } from 'lucide-react';
import {
  PipelineTicket,
  TicketStatus,
  ZoneType,
  JobPosition,
  SiteSettings,
  ZoneConfigs,
  CandidateTC,
} from '../types/pipeline';
import { ZONE_LABEL, STATUS_LABEL, PIPE_ORDER } from '../data/pipelineSeed';
import { defaultModulesFor, positionLabel } from '../lib/assessment';
import { formatDate, nowISO } from '../lib/date';
import { showToast } from './Toast';

interface TicketAdminPanelProps {
  tickets: PipelineTicket[];
  positions: JobPosition[];
  zoneConfigs: ZoneConfigs;
  settings: SiteSettings;
  onSaveTicket: (t: PipelineTicket) => Promise<boolean>;
  onDeleteTickets: (ids: string[]) => Promise<boolean>;
}

/** Editable copy of the fields an admin can change on a ticket. */
interface TicketForm {
  status: TicketStatus;
  zone: ZoneType;
  position: string;
  location: string;
  requestedBy: string;
  requestDate: string;
  skills: string;
  candidateName: string;
  interviewDate: string;
  tcEntryDate: string;
  selfDeclaredTech: string;
  mentor: string;
  classStartDate: string;
  buddy: string;
  handoverDate: string;
  opsConfirmed: boolean;
  customFields: Record<string, any>;
}

const toForm = (t: PipelineTicket): TicketForm => ({
  status: t.status,
  zone: t.zone,
  position: t.position ?? '',
  location: t.location,
  requestedBy: t.requestedBy,
  requestDate: t.requestDate,
  skills: (t.requiredSkills ?? []).join('\n'),
  candidateName: t.hr?.candidateName ?? '',
  interviewDate: t.hr?.interviewDate ?? '',
  tcEntryDate: t.hr?.tcEntryDate ?? '',
  selfDeclaredTech: t.hr?.selfDeclaredTech ?? '',
  mentor: t.tc?.mentor ?? '',
  classStartDate: t.tc?.classStartDate ?? '',
  buddy: t.tc?.outcome?.buddy ?? '',
  handoverDate: t.tc?.outcome?.date ?? '',
  opsConfirmed: Boolean(t.tc?.outcome?.opsConfirmed),
  customFields: { ...(t.customFields ?? {}) },
});

const stageIndex = (s: TicketStatus) => PIPE_ORDER.indexOf(s);

/**
 * Applies the form to the ticket. Moving a ticket to a later stage creates the HR / TC /
 * handover records that stage needs, so every other screen keeps working.
 */
export function applyTicketForm(
  t: PipelineTicket,
  f: TicketForm,
  zoneConfigs: ZoneConfigs,
  positions: JobPosition[]
): PipelineTicket {
  const idx = stageIndex(f.status);
  const hrFilled = [f.candidateName, f.interviewDate, f.tcEntryDate, f.selfDeclaredTech].some(v => v.trim());
  const hr =
    hrFilled || idx >= stageIndex('referred_to_training')
      ? {
          ...(t.hr ?? {}),
          candidateName: f.candidateName.trim(),
          interviewDate: f.interviewDate.trim(),
          tcEntryDate: f.tcEntryDate.trim(),
          selfDeclaredTech: f.selfDeclaredTech.trim(),
        }
      : t.hr;

  let tc: CandidateTC | null = t.tc;
  if (!tc && idx >= stageIndex('training')) {
    tc = {
      mentor: null,
      interviewDate: hr?.interviewDate || null,
      docsReceived: true,
      initialReview: 'approved',
      initialReviewNote: '',
      assignedModules: defaultModulesFor(f.zone, f.position, zoneConfigs, positions).map(id => ({ id, done: false })),
      evalAttempts: 0,
      evalDecision: null,
      evalProgress: {},
      outcome: null,
    };
  }
  if (tc) {
    tc = { ...tc, mentor: f.mentor.trim() || tc.mentor, classStartDate: f.classStartDate.trim() || tc.classStartDate };
    if (f.status === 'handover' || tc.outcome) {
      const prev = tc.outcome;
      tc.outcome = {
        type: prev?.type ?? 'handover',
        date: f.handoverDate.trim() || prev?.date || nowISO(),
        buddy: f.buddy.trim(),
        opsConfirmed: f.opsConfirmed,
        opsConfirmedDate: f.opsConfirmed ? prev?.opsConfirmedDate || nowISO() : null,
        report: prev?.report ?? { visits: 0, nonConformities: 0, durationDays: 0 },
      };
    }
  }

  return {
    ...t,
    status: f.status,
    zone: f.zone,
    position: f.position || undefined,
    location: f.location.trim(),
    requestedBy: f.requestedBy.trim(),
    requestDate: f.requestDate.trim() || t.requestDate,
    requiredSkills: f.skills.split('\n').map(s => s.trim()).filter(Boolean),
    hr: hr ?? null,
    tc,
    customFields: f.customFields,
  };
}

export const TicketAdminPanel: React.FC<TicketAdminPanelProps> = ({
  tickets,
  positions,
  zoneConfigs,
  settings,
  onSaveTicket,
  onDeleteTickets,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<TicketStatus | ''>('');
  const [zoneFilter, setZoneFilter] = useState<ZoneType | ''>('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<TicketForm | null>(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(
    () =>
      tickets.filter(t => {
        if (statusFilter && t.status !== statusFilter) return false;
        if (zoneFilter && t.zone !== zoneFilter) return false;
        const q = search.trim();
        return !q || [t.id, t.location, t.requestedBy, t.hr?.candidateName, positionLabel(positions, t.position)].some(v => v?.includes(q));
      }),
    [tickets, statusFilter, zoneFilter, search, positions]
  );

  const allVisibleSelected = filtered.length > 0 && filtered.every(t => selected.has(t.id));
  const toggle = (id: string) =>
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () =>
    setSelected(prev => {
      const next = new Set(prev);
      filtered.forEach(t => (allVisibleSelected ? next.delete(t.id) : next.add(t.id)));
      return next;
    });

  const remove = async (ids: string[]) => {
    if (ids.length === 0) return;
    const label = ids.length === 1 ? 'این تیکت' : `${ids.length.toLocaleString('fa-IR')} تیکت انتخاب‌شده`;
    if (!confirm(`${label} به‌طور کامل حذف شود؟ تاریخچه و نتایج ارزیابی روی تیکت هم پاک می‌شوند و قابل بازگشت نیست.`)) return;
    setBusy(true);
    const ok = await onDeleteTickets(ids);
    setBusy(false);
    if (ok) {
      setSelected(prev => new Set([...prev].filter(id => !ids.includes(id))));
      if (editingId && ids.includes(editingId)) setEditingId(null);
      showToast(`${ids.length.toLocaleString('fa-IR')} تیکت حذف شد.`, 'success');
    }
  };

  const openEdit = (t: PipelineTicket) => {
    setEditingId(t.id);
    setForm(toForm(t));
  };

  const editing = tickets.find(t => t.id === editingId);

  const save = async () => {
    if (!editing || !form) return;
    if (!form.location.trim() || !form.requestedBy.trim()) {
      showToast('شعبه و درخواست‌دهنده نمی‌توانند خالی باشند.', 'warning');
      return;
    }
    if (stageIndex(form.status) >= stageIndex('referred_to_training') && !form.candidateName.trim()) {
      showToast('برای این مرحله نام کاندیدا لازم است.', 'warning');
      return;
    }
    setBusy(true);
    const ok = await onSaveTicket(applyTicketForm(editing, form, zoneConfigs, positions));
    setBusy(false);
    if (ok) {
      showToast('تیکت به‌روزرسانی شد.', 'success');
      setEditingId(null);
    }
  };

  const set = <K extends keyof TicketForm>(k: K, v: TicketForm[K]) => setForm(prev => (prev ? { ...prev, [k]: v } : prev));
  const input = (k: keyof TicketForm, label: string, placeholder = '') => (
    <label className="block">
      <span className="block text-[#1A1B1F] font-bold mb-1">{label}</span>
      <input
        value={String(form?.[k] ?? '')}
        placeholder={placeholder}
        onChange={e => set(k, e.target.value as never)}
        className="w-full md-input"
      />
    </label>
  );

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E3E2E7] rounded-3xl p-6 shadow-sm">
        <h3 className="text-sm font-bold text-[#1A1B1F] flex items-center gap-2">
          <Ticket className="w-4 h-4 text-[#F5A623]" />
          <span>مدیریت تیکت‌های ثبت‌شده</span>
        </h3>
        <p className="text-xs text-[#524534] mt-0.5">
          ویرایش مرحله و فیلدهای هر تیکت، و حذف کامل یک یا چند تیکت. هر تغییر مرحله در تاریخچه پوزیشن ثبت می‌شود.
        </p>
      </div>

      <div className="flex flex-col lg:flex-row gap-3 text-xs">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#857462] absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="جستجو در شناسه، شعبه، کاندیدا، بخش یا درخواست‌دهنده..."
            className="w-full md-input pr-9"
          />
        </div>
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value as TicketStatus | '')} className="md-input lg:w-52">
          <option value="">همه مراحل</option>
          {PIPE_ORDER.map(s => (
            <option key={s} value={s}>{STATUS_LABEL[s]}</option>
          ))}
        </select>
        <select value={zoneFilter} onChange={e => setZoneFilter(e.target.value as ZoneType | '')} className="md-input lg:w-36">
          <option value="">همه زون‌ها</option>
          {(['hub', 'superhub', 'irancell'] as ZoneType[]).map(z => (
            <option key={z} value={z}>{ZONE_LABEL[z]}</option>
          ))}
        </select>
        <button
          disabled={selected.size === 0 || busy}
          onClick={() => remove([...selected])}
          className="md-btn-danger text-xs flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>حذف انتخاب‌شده‌ها ({selected.size.toLocaleString('fa-IR')})</span>
        </button>
      </div>

      <div className="bg-white border border-[#E3E2E7] rounded-3xl shadow-xs overflow-x-auto">
        <table className="w-full text-xs text-right">
          <thead className="bg-[#FAF8FE] text-[#524534]">
            <tr>
              <th className="p-3 w-10">
                <input type="checkbox" checked={allVisibleSelected} onChange={toggleAll} className="accent-[#F5A623]" title="انتخاب همه" />
              </th>
              <th className="p-3">بخش / شعبه</th>
              <th className="p-3">کاندیدا</th>
              <th className="p-3">مرحله</th>
              <th className="p-3">تاریخ درخواست</th>
              <th className="p-3 w-24"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(t => (
              <tr key={t.id} className="border-t border-[#E3E2E7] hover:bg-[#FAF8FE]">
                <td className="p-3">
                  <input type="checkbox" checked={selected.has(t.id)} onChange={() => toggle(t.id)} className="accent-[#F5A623]" />
                </td>
                <td className="p-3">
                  <b className="text-[#1A1B1F] block">{positionLabel(positions, t.position)}</b>
                  <span className="text-[#524534]">{ZONE_LABEL[t.zone]} · {t.location}</span>
                </td>
                <td className="p-3 text-[#1A1B1F]">{t.hr?.candidateName || '—'}</td>
                <td className="p-3">
                  <span className={`pl-tag ${t.status === 'handover' ? 'good' : ''}`}>{STATUS_LABEL[t.status]}</span>
                </td>
                <td className="p-3 font-mono text-[#524534]">{formatDate(t.requestDate)}</td>
                <td className="p-3">
                  <div className="flex items-center gap-1 justify-end">
                    <button onClick={() => openEdit(t)} className="p-1.5 rounded-xl text-[#835500] hover:bg-amber-50" title="ویرایش">
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => remove([t.id])} disabled={busy} className="p-1.5 rounded-xl text-rose-600 hover:bg-rose-50" title="حذف">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="p-10 text-center text-[#524534]">تیکتی با این فیلترها پیدا نشد.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && form && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E2E7] rounded-3xl max-w-3xl w-full p-6 text-right space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto text-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#1A1B1F]">ویرایش تیکت</h3>
                <span className="text-[11px] text-[#857462] font-mono">{editing.id}</span>
              </div>
              <button onClick={() => setEditingId(null)} className="w-8 h-8 rounded-full bg-[#F4F3F8] flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>

            <section className="space-y-3">
              <h4 className="font-bold text-[#835500]">مرحله (استپ) پایپ‌لاین</h4>
              <select value={form.status} onChange={e => set('status', e.target.value as TicketStatus)} className="w-full md-input font-bold">
                {PIPE_ORDER.map(s => (
                  <option key={s} value={s}>{STATUS_LABEL[s]}</option>
                ))}
              </select>
              {form.status !== editing.status && (
                <p className="flex items-start gap-1.5 text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    مرحله از «{STATUS_LABEL[editing.status]}» به «{STATUS_LABEL[form.status]}» تغییر می‌کند و در تاریخچه ثبت می‌شود.
                    اگر پرونده آموزش یا تحویل وجود نداشته باشد، با مقادیر پیش‌فرض ساخته می‌شود.
                  </span>
                </p>
              )}
            </section>

            <section className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <h4 className="font-bold text-[#835500] md:col-span-2">اطلاعات درخواست</h4>
              <label className="block">
                <span className="block text-[#1A1B1F] font-bold mb-1">زون</span>
                <select value={form.zone} onChange={e => set('zone', e.target.value as ZoneType)} className="w-full md-input">
                  {(['hub', 'superhub', 'irancell'] as ZoneType[]).map(z => (
                    <option key={z} value={z}>{ZONE_LABEL[z]}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block text-[#1A1B1F] font-bold mb-1">بخش استخدام</span>
                <select value={form.position} onChange={e => set('position', e.target.value)} className="w-full md-input">
                  <option value="">تعیین‌نشده</option>
                  {positions.map(p => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </label>
              {input('location', 'شعبه / لوکیشن')}
              {input('requestedBy', 'درخواست‌دهنده')}
              {input('requestDate', 'تاریخ درخواست', '۱۴۰۵/۰۹/۰۷')}
              <label className="block md:col-span-2">
                <span className="block text-[#1A1B1F] font-bold mb-1">مهارت‌های موردنیاز (هر مورد در یک خط)</span>
                <textarea rows={3} value={form.skills} onChange={e => set('skills', e.target.value)} className="w-full md-input" />
              </label>
              {(settings.ticketCustomFields ?? []).map(def => (
                <label key={def.id} className="block">
                  <span className="block text-[#1A1B1F] font-bold mb-1">{def.label}</span>
                  {def.type === 'select' ? (
                    <select
                      value={String(form.customFields[def.key] ?? '')}
                      onChange={e => set('customFields', { ...form.customFields, [def.key]: e.target.value })}
                      className="w-full md-input"
                    >
                      <option value="">—</option>
                      {(def.options ?? []).map(o => (
                        <option key={o} value={o}>{o}</option>
                      ))}
                    </select>
                  ) : def.type === 'checkbox' ? (
                    <input
                      type="checkbox"
                      checked={Boolean(form.customFields[def.key])}
                      onChange={e => set('customFields', { ...form.customFields, [def.key]: e.target.checked })}
                      className="accent-[#F5A623] w-4 h-4"
                    />
                  ) : (
                    <input
                      type={def.type === 'number' ? 'number' : 'text'}
                      value={String(form.customFields[def.key] ?? '')}
                      onChange={e => set('customFields', { ...form.customFields, [def.key]: def.type === 'number' ? Number(e.target.value) : e.target.value })}
                      className="w-full md-input"
                    />
                  )}
                </label>
              ))}
            </section>

            <section className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <h4 className="font-bold text-[#835500] md:col-span-2">منابع انسانی (HR)</h4>
              {input('candidateName', 'نام کاندیدا')}
              {input('interviewDate', 'تاریخ مصاحبه HR', '۱۴۰۵/۰۹/۰۷')}
              {input('tcEntryDate', 'تاریخ ورود به TC', '۱۴۰۵/۰۹/۰۷')}
              {input('selfDeclaredTech', 'خوداظهاری فنی')}
            </section>

            <section className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <h4 className="font-bold text-[#835500] md:col-span-2">آموزش و تحویل</h4>
              {input('mentor', 'مربی (Mentor)')}
              {input('classStartDate', 'تاریخ شروع کلاس', '۱۴۰۵/۰۹/۰۷')}
              {(form.status === 'handover' || editing.tc?.outcome) && (
                <>
                  {input('handoverDate', 'تاریخ تحویل به عملیات', '۱۴۰۵/۰۹/۰۷')}
                  {input('buddy', 'همراه روز اول (Buddy)')}
                  <label className="flex items-center gap-2 md:col-span-2 font-bold text-[#1A1B1F]">
                    <input type="checkbox" checked={form.opsConfirmed} onChange={e => set('opsConfirmed', e.target.checked)} className="accent-[#F5A623] w-4 h-4" />
                    <span>دریافت نیرو توسط عملیات تأیید شده است</span>
                  </label>
                </>
              )}
            </section>

            <div className="flex flex-wrap gap-2 pt-2 border-t border-[#E3E2E7]">
              <button onClick={save} disabled={busy} className="md-btn-primary text-xs px-6 py-2.5 disabled:opacity-50">
                ذخیره تغییرات
              </button>
              <button onClick={() => setEditingId(null)} className="md-btn-secondary text-xs px-6 py-2.5">
                انصراف
              </button>
              <button
                onClick={() => remove([editing.id])}
                disabled={busy}
                className="md-btn-danger text-xs px-4 py-2.5 mr-auto flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>حذف کامل تیکت</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
