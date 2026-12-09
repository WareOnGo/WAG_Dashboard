import { useEffect, useState } from 'react';
import { Alert, Button, Input, Modal, Select } from 'antd';
import { aiQaService } from '../../services/aiQaService';
import EmployeeFilter from './EmployeeFilter';
import SendSummary from './SendSummary';
export default function BulkQaDialog({ open, onClose, onSent, initialFilters = {} }) {
  const [filters, setFilters] = useState(() => Object.fromEntries(
    ['enteredBy', 'city', 'micromarket', 'enteredFrom', 'enteredTo'].filter(key => initialFilters[key]).map(key => [key, initialFilters[key]])
  ));
  const [options, setOptions] = useState({}), [preview, setPreview] = useState(null), [outcome, setOutcome] = useState(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    aiQaService.options(controller.signal).then(data => { if (!controller.signal.aborted) setOptions(data); }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, []);
  function update(key, value) { setFilters(current => ({ ...current, [key]: value || undefined })); setPreview(null); setOutcome(null); }
  async function check() {
    setBusy(true); setError(''); setOutcome(null);
    try { setPreview(await aiQaService.preview(filters)); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function send() {
    setBusy(true); setError('');
    try { const result = await aiQaService.send(preview.preview_id, preview.count); setOutcome(result); onSent?.(result); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <Modal title="Bulk send to AI review" open={open} onCancel={onClose} closable={!busy} maskClosable={false}
    footer={<><Button disabled={busy} onClick={onClose}>{outcome ? 'Done' : 'Cancel'}</Button>{!outcome && <Button loading={busy} onClick={check}>Preview count</Button>}
      {preview && !outcome && <Button type="primary" loading={busy} disabled={!preview.count} onClick={send}>Send {preview.count} warehouses</Button>}</>}>
    <p>Choose any mix of filters. Empty means all. Only warehouses with no previous AI evaluation are sent. Evaluation continues in the background.</p>
    <EmployeeFilter label="Entered by" multiple value={filters.enteredBy?.split(',') || []} options={options.employees || []} disabled={busy} onChange={v => update('enteredBy', v.join(','))} />
    <div className="fr-queue-review-filter"><label>City</label><Select aria-label="Bulk city" allowClear showSearch disabled={busy} value={filters.city} onChange={v => update('city', v)} options={(options.cities || []).map(value => ({ value, label: value }))} /></div>
    <div className="fr-queue-review-filter"><label>Micromarket</label><Select aria-label="Bulk micromarket" mode="multiple" allowClear showSearch disabled={busy} value={filters.micromarket?.split(',') || []} onChange={v => update('micromarket', v.join(','))} options={(options.micromarkets || []).map(value => ({ value, label: value }))} /></div>
    <div className="fr-row"><label>Entered from<Input type="date" aria-label="Entered from" disabled={busy} value={filters.enteredFrom || ''} onChange={e => update('enteredFrom', e.target.value)} /></label>
      <label>Entered to<Input type="date" aria-label="Entered to" disabled={busy} value={filters.enteredTo || ''} onChange={e => update('enteredTo', e.target.value)} /></label></div>
    {preview && !outcome && <Alert type="info" message={`Send ${preview.count} of ${preview.matched} matching warehouses to AI review?`} description="The selection is fixed by this preview. Warehouses that become ineligible before sending will be skipped." />}
    {error && <Alert type="error" role="alert" message={error} />}
    <SendSummary summary={outcome?.summary || preview?.summary} preview={!outcome} />
  </Modal>;
}
