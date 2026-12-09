import { useState } from 'react';
import { Alert, Input, Modal, Select } from 'antd';
import { aiQaService } from '../../services/aiQaService';
export default function BulkResolveDialog({ action, rows, onClose, onSaved }) {
  const [note, setNote] = useState(''), [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const dismiss = action === 'dismiss';
  async function submit() {
    if (!rows.length || busy) return;
    setBusy(true); setError('');
    try {
      const result = await aiQaService.resolve({ action, note: note.trim(), ...(dismiss ? { reason } : {}),
        items: rows.map(row => ({ run_id: row.run_id, warehouse_id: row.warehouse_id, expected_version: row.version })) });
      onSaved(result);
      if (result.failed.length) setError(`${result.succeeded.length} completed. ${result.failed.map(f => `WH${f.warehouse_id}: ${f.message}`).join(' ')}`);
      else onClose();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <Modal open title={`${dismiss ? 'Dismiss' : 'Approve'} ${rows.length} reviews?`} onCancel={onClose} closable={!busy} maskClosable={false}
    onOk={submit} confirmLoading={busy} okText={`Confirm ${dismiss ? 'dismissal' : 'approval'}`} okButtonProps={{ disabled: !rows.length || !note.trim() || dismiss && !reason }}>
    <p>{dismiss ? 'Dismiss all flags on the selected warehouses. Their original findings and your reason remain in the history.' : 'Approve all AI flags on the selected warehouses. Employee assignment still requires confirmation in each review.'}</p>
    {dismiss && <Select aria-label="Bulk dismissal reason" value={reason || undefined} placeholder="Choose a reason" onChange={setReason} options={[
      ['INCORRECT', 'Incorrect flags'], ['NOT_ACTIONABLE', 'Not actionable'], ['DUPLICATE', 'Duplicate issues'], ['INSUFFICIENT_EVIDENCE', 'Insufficient evidence'], ['OUT_OF_SCOPE', 'Outside scope']
    ].map(([value, label]) => ({ value, label }))} />}
    <label className="fr-label">Review comment<Input.TextArea aria-label="Bulk review comment" value={note} onChange={e => setNote(e.target.value)} maxLength={500} /></label>
    {error && <Alert type="error" role="alert" message={error} />}
  </Modal>;
}
