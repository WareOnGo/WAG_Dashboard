import { useRef, useState } from 'react';
import { Alert, Button, Input, Modal } from 'antd';
import { aiQaService } from '../../services/aiQaService';
import SendSummary from './SendSummary';
function parseWarehouseIds(text) {
  const tokens = text.trim().split(/[\s,]+/).filter(Boolean);
  if (tokens.some(s => !/^\d+$/.test(s) || Number(s) < 1 || Number(s) > 2147483647)) return { ids: [], error: 'Use positive warehouse IDs separated by commas, spaces or new lines.' };
  const ids = [...new Set(tokens.map(Number))];
  return { ids, error: ids.length > 10000 ? 'Use up to 10,000 warehouse IDs.' : '' };
}
export default function SendQaDialog({ open, onClose, onSent }) {
  const [text, setText] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [summary, setSummary] = useState(null);
  const completed = useRef(new Map());
  const [importFailed, setImportFailed] = useState(false);
  const parsed = parseWarehouseIds(text);
  function changeIds(value) { setText(value); setSummary(null); setError(''); setImportFailed(false); completed.current.clear(); }
  async function importFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError('');
    setImportFailed(true);
    if (file.size > 2 * 1024 * 1024) { setError('Use a CSV or .xlsx file up to 2 MB.'); event.target.value = ''; return; }
    setBusy(true);
    try {
      const content = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = reject; reader.readAsDataURL(file); });
      const imported = await aiQaService.importIds({ filename: file.name, content });
      changeIds(imported.warehouse_ids.join(', '));
    } catch (e) { setError(e.message || 'Could not read the file.'); }
    finally { setBusy(false); event.target.value = ''; }
  }
  async function send() {
    if (busy || importFailed || parsed.error || !parsed.ids.length) return;
    setBusy(true); setError('');
    const combined = {};
    try {
      for (let offset = 0; offset < parsed.ids.length; offset += 100) {
        let result = completed.current.get(offset);
        if (!result) {
          result = await aiQaService.createRun(parsed.ids.slice(offset, offset + 100));
          completed.current.set(offset, result);
          onSent?.(result);
        }
        for (const [reason, ids] of Object.entries(result.summary || { sent: parsed.ids.slice(offset, offset + (result.queued || 0)) }))
          combined[reason] = [...(combined[reason] || []), ...ids];
        setSummary({ ...combined });
      }
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <Modal title="Run warehouse QA" open={open} onCancel={onClose} closable={!busy} keyboard={!busy} maskClosable={false}
    footer={<><Button disabled={busy} onClick={onClose}>{summary ? 'Done' : 'Cancel'}</Button><Button type="primary" loading={busy} disabled={importFailed || !!parsed.error || !parsed.ids.length || !!summary && !error} onClick={send}>Run QA</Button></>}>
    <p>Send PEB and Shed warehouses for AI review. Existing reviews, other warehouse types and missing IDs are skipped.</p>
    <label className="fr-label" htmlFor="aiq-batch-ids">Warehouse IDs</label>
    <Input.TextArea id="aiq-batch-ids" value={text} disabled={busy} onChange={e => changeIds(e.target.value)} autoSize={{ minRows: 3, maxRows: 8 }} />
    <p aria-live="polite">{parsed.ids.length} unique warehouse IDs found</p>
    <label className="fr-label">Upload CSV or Excel (.xlsx)<input aria-label="Upload warehouse IDs" type="file" accept=".csv,.xlsx" disabled={busy} onChange={importFile} /></label>
    <p className="fr-help">Include a Warehouse ID column in the first row. Up to 10,000 IDs and 2 MB.</p>
    {(error || parsed.error) && <Alert type="error" role="alert" message={error || parsed.error}
      description={importFailed ? 'Upload a valid file or edit the IDs above to continue.' : undefined} />}
    <SendSummary summary={summary} />
  </Modal>;
}
