import { describe, expect, it } from 'vitest';
import { applyTicketForm } from '../../src/components/TicketAdminPanel';
import { DEFAULT_POSITIONS } from '../../src/data/pipelineEval';
import { ZONES_INIT } from '../../src/data/pipelineSeed';
import type { PipelineTicket } from '../../src/types/pipeline';

const base: PipelineTicket = {
  id: 't1', zone: 'hub', position: 'packing', location: 'هاب ۳', requiredSkills: ['a'], requestedBy: 'ops',
  requestDate: '1405/09/01', status: 'requested', hrSeen: false, returnHistory: [], hr: null, tc: null,
};

const form = (over = {}) => ({
  status: base.status, zone: base.zone, position: 'packing', location: 'هاب ۳', requestedBy: 'ops', requestDate: '1405/09/01',
  skills: 'a\nb', candidateName: '', interviewDate: '', tcEntryDate: '', selfDeclaredTech: '', mentor: '', classStartDate: '',
  buddy: '', handoverDate: '', opsConfirmed: false, customFields: {}, ...over,
});

describe('applyTicketForm', () => {
  it('edits fields without inventing stage data', () => {
    const t = applyTicketForm(base, form({ location: 'هاب ۴' }), ZONES_INIT, DEFAULT_POSITIONS);
    expect(t).toMatchObject({ location: 'هاب ۴', requiredSkills: ['a', 'b'], hr: null, tc: null });
  });

  it('creates HR, training and handover records when jumping to handover', () => {
    const t = applyTicketForm(base, form({ status: 'handover', candidateName: 'رضا', buddy: 'سینا', opsConfirmed: true }), ZONES_INIT, DEFAULT_POSITIONS);
    expect(t.hr?.candidateName).toBe('رضا');
    expect(t.tc?.assignedModules.map(m => m.id)).toEqual(['M1', 'M3', 'M4']);
    expect(t.tc?.outcome).toMatchObject({ buddy: 'سینا', opsConfirmed: true });
    expect(t.tc?.outcome?.opsConfirmedDate).toBeTruthy();
  });
});
