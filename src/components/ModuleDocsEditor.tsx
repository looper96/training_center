import React, { useMemo, useState } from 'react';
import { FileText, PlusCircle, Edit3, Trash2, ArrowUp, ArrowDown, X, Eye } from 'lucide-react';
import { ModuleDocItem, TrainingModule } from '../types/pipeline';
import {
  DOC_TEMPLATE,
  htmlToSections,
  sanitizeDocHtml,
  sectionsToHtml,
  DOC_BODY_CLASS,
  type DocSection,
  type DocSectionType,
} from '../lib/docFormat';
import { showToast } from './Toast';

interface ModuleDocsEditorProps {
  canEdit: boolean;
  modules: TrainingModule[];
  docs: Record<string, ModuleDocItem[]>;
  onSave: (moduleId: string, items: ModuleDocItem[]) => Promise<boolean>;
}

const TYPE_LABEL: Record<DocSectionType, string> = {
  text: 'متن (پاراگراف)',
  list: 'فهرست نقطه‌ای',
  table: 'جدول',
  note: 'کادر یادداشت',
  html: 'HTML (پیشرفته)',
};

const BODY_HINT: Record<DocSectionType, string> = {
  text: 'متن این بخش... (پاراگراف‌ها را با یک خط خالی جدا کنید)',
  list: 'هر مورد در یک خط — مثال: **چیدمان (Stow):** بر اساس لیبل و FIFO',
  table: 'هر ردیف در یک خط، ستون‌ها با | جدا شوند؛ خط اول عنوان ستون‌هاست\nمثال: آیتم | دما | ماندگاری',
  note: 'متن کادر برجسته (مثلاً قانون خط قرمز یا توجه مهم)',
  html: '<p>...</p>',
};


export const ModuleDocsEditor: React.FC<ModuleDocsEditorProps> = ({ canEdit, modules, docs, onSave }) => {
  const [moduleId, setModuleId] = useState(modules[0]?.id ?? 'M1');
  // index of the document being edited; -1 = new document; null = none
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [sections, setSections] = useState<DocSection[]>([]);
  const [busy, setBusy] = useState(false);

  const items = docs[moduleId] ?? [];
  const moduleName = modules.find(m => m.id === moduleId)?.name ?? '';
  const previewHtml = useMemo(() => sectionsToHtml(sections), [sections]);

  const guard = () => {
    if (!canEdit) showToast('حساب کاربری شما دارای دسترسی فقط مشاهده است.', 'warning');
    return canEdit;
  };

  const persist = async (next: ModuleDocItem[], message: string) => {
    setBusy(true);
    const ok = await onSave(moduleId, next);
    setBusy(false);
    if (ok) showToast(message, 'success');
    return ok;
  };

  const openNew = () => {
    if (!guard()) return;
    setEditIndex(-1);
    setTitle(`[${moduleId}] `);
    setSections(DOC_TEMPLATE.map(s => ({ ...s })));
  };

  const openEdit = (i: number) => {
    if (!guard()) return;
    setEditIndex(i);
    setTitle(items[i].t);
    setSections(htmlToSections(items[i].h));
  };

  const save = async () => {
    if (!title.trim() || title.trim() === `[${moduleId}]`) {
      showToast('عنوان سند را وارد کنید.', 'warning');
      return;
    }
    if (!previewHtml.trim()) {
      showToast('حداقل یک بخش با محتوا لازم است.', 'warning');
      return;
    }
    const doc: ModuleDocItem = { t: title.trim(), h: previewHtml };
    const next = editIndex === -1 || editIndex === null ? [...items, doc] : items.map((d, i) => (i === editIndex ? doc : d));
    if (await persist(next, editIndex === -1 ? 'سند آموزشی جدید اضافه شد.' : 'سند آموزشی به‌روزرسانی شد.')) setEditIndex(null);
  };

  const remove = async (i: number) => {
    if (!guard() || !confirm(`سند «${items[i].t}» حذف شود؟`)) return;
    await persist(items.filter((_, j) => j !== i), 'سند حذف شد.');
  };

  const move = async (i: number, dir: -1 | 1) => {
    if (!guard()) return;
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    await persist(next, 'ترتیب اسناد ذخیره شد.');
  };

  const setSection = (i: number, patch: Partial<DocSection>) =>
    setSections(prev => prev.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const moveSection = (i: number, dir: -1 | 1) =>
    setSections(prev => {
      const j = i + dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E3E2E7] rounded-3xl p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#1A1B1F] flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#F5A623]" />
            <span>محتوای آموزشی ماژول‌ها (داک آموزشی)</span>
          </h3>
          <p className="text-xs text-[#524534] mt-0.5">
            افزودن و ویرایش اسناد آموزشی هر ماژول با همان قالب داک‌های فعلی: عنوان + بخش‌ها (هدف، آموزش/استاندارد عملیاتی، نکات QC و ایمنی، اشتباهات رایج، معیار قبولی و…)
          </p>
        </div>
        <select
          value={moduleId}
          onChange={e => {
            setModuleId(e.target.value);
            setEditIndex(null);
          }}
          className="md-input text-xs font-bold md:w-72"
        >
          {modules.map(m => (
            <option key={m.id} value={m.id}>
              {m.id} — {m.name} ({(docs[m.id]?.length ?? 0).toLocaleString('fa-IR')} سند)
            </option>
          ))}
        </select>
      </div>

      {editIndex === null ? (
        <div className="bg-white border border-[#E3E2E7] rounded-3xl p-6 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h4 className="text-xs font-bold text-[#1A1B1F]">
              اسناد {moduleId} — {moduleName}
            </h4>
            <button onClick={openNew} disabled={busy} className="md-btn-primary text-xs flex items-center gap-1.5">
              <PlusCircle className="w-4 h-4" />
              <span>افزودن سند آموزشی</span>
            </button>
          </div>
          {items.length === 0 && (
            <div className="text-xs text-[#524534] bg-[#F4F3F8] p-4 rounded-2xl border border-[#E3E2E7]">
              هنوز سندی برای این ماژول ثبت نشده است.
            </div>
          )}
          {items.map((d, i) => (
            <div key={i} className="bg-[#F4F3F8] border border-[#E3E2E7] rounded-2xl p-3 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-6 h-6 rounded-full bg-[#F5A623]/20 text-[#835500] font-mono font-bold flex items-center justify-center text-[10px] shrink-0">
                  {i + 1}
                </span>
                <strong className="text-[#1A1B1F] truncate">{d.t}</strong>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button onClick={() => move(i, -1)} disabled={busy || i === 0} className="p-1.5 rounded-xl hover:bg-white disabled:opacity-30" title="بالا">
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button onClick={() => move(i, 1)} disabled={busy || i === items.length - 1} className="p-1.5 rounded-xl hover:bg-white disabled:opacity-30" title="پایین">
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button onClick={() => openEdit(i)} className="p-1.5 rounded-xl text-[#835500] hover:bg-amber-50" title="ویرایش">
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button onClick={() => remove(i)} disabled={busy} className="p-1.5 rounded-xl text-rose-600 hover:bg-rose-50" title="حذف">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="bg-white border border-[#E3E2E7] rounded-3xl p-6 shadow-xs space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-[#1A1B1F]">{editIndex === -1 ? 'سند آموزشی جدید' : 'ویرایش سند آموزشی'} — {moduleId}</h4>
              <button onClick={() => setEditIndex(null)} className="w-8 h-8 rounded-full bg-[#F4F3F8] flex items-center justify-center" title="بستن">
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block">
              <span className="block text-[#1A1B1F] font-bold mb-1">عنوان سند</span>
              <input value={title} onChange={e => setTitle(e.target.value)} className="w-full md-input font-bold" placeholder={`[${moduleId}] T12 — ...`} />
            </label>

            <p className="text-[11px] text-[#524534] bg-[#FAF8FE] border border-[#E3E2E7] rounded-xl p-2.5">
              برای پررنگ کردن بخشی از متن آن را بین دو ستاره بگذارید؛ مثلاً <span dir="ltr" className="font-mono">**ثبت در پنل:**</span> متن…
            </p>

            {sections.map((s, i) => (
              <div key={i} className="bg-[#FAF8FE] border border-[#E3E2E7] rounded-2xl p-3 space-y-2">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={s.heading}
                    onChange={e => setSection(i, { heading: e.target.value })}
                    placeholder="عنوان بخش (مثلاً: هدف)"
                    className="flex-1 md-input font-bold"
                  />
                  <select value={s.type} onChange={e => setSection(i, { type: e.target.value as DocSectionType })} className="md-input sm:w-40">
                    {(Object.keys(TYPE_LABEL) as DocSectionType[]).map(t => (
                      <option key={t} value={t}>{TYPE_LABEL[t]}</option>
                    ))}
                  </select>
                  <div className="flex items-center gap-1">
                    <button onClick={() => moveSection(i, -1)} disabled={i === 0} className="p-1.5 rounded-xl hover:bg-white disabled:opacity-30" title="بالا">
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => moveSection(i, 1)} disabled={i === sections.length - 1} className="p-1.5 rounded-xl hover:bg-white disabled:opacity-30" title="پایین">
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => setSections(prev => prev.filter((_, j) => j !== i))} className="p-1.5 rounded-xl text-rose-600 hover:bg-rose-50" title="حذف بخش">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <textarea
                  rows={s.type === 'text' ? 3 : 5}
                  value={s.body}
                  onChange={e => setSection(i, { body: e.target.value })}
                  placeholder={BODY_HINT[s.type]}
                  className={`w-full md-input leading-relaxed ${s.type === 'html' ? 'font-mono' : ''}`}
                  dir={s.type === 'html' ? 'ltr' : 'rtl'}
                />
              </div>
            ))}

            <div className="flex flex-wrap gap-2">
              <button onClick={() => setSections(prev => [...prev, { heading: '', type: 'list', body: '' }])} className="md-btn-secondary text-xs flex items-center gap-1.5">
                <PlusCircle className="w-3.5 h-3.5" />
                <span>افزودن بخش</span>
              </button>
              <button onClick={save} disabled={busy} className="md-btn-primary text-xs px-6 disabled:opacity-50">
                ذخیره سند
              </button>
            </div>
          </div>

          <div className="bg-white border border-[#E3E2E7] rounded-3xl p-6 shadow-xs space-y-3">
            <h4 className="text-xs font-bold text-[#835500] flex items-center gap-1.5">
              <Eye className="w-4 h-4" />
              <span>پیش‌نمایش (همان نمایشی که در داک آموزشی دیده می‌شود)</span>
            </h4>
            <h2 className="text-lg font-bold text-[#1A1B1F] border-b border-[#E3E2E7] pb-3">{title || '—'}</h2>
            <div className={DOC_BODY_CLASS} dangerouslySetInnerHTML={{ __html: sanitizeDocHtml(previewHtml) }} />
          </div>
        </div>
      )}
    </div>
  );
};
