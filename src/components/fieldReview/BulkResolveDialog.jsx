import { useState } from 'react';
import { Alert, Button, Input, Modal, Select } from 'antd';
import { aiQaService } from '../../services/aiQaService';
export default function BulkResolveDialog({ action, rows, onClose, onSaved }) {
  const [note, setNote] = useState(''), [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  // Polling can replace queue rows while the confirmation is open. Submit the
  // original versions so the server can flag any intervening edits.
  const [items] = useState(() => rows.map(row => ({
    run_id: row.run_id, warehouse_id: row.warehouse_id, expected_version: row.version,
  })));
  const [receipt, setReceipt] = useState('');
  const dismiss = action === 'dismiss';
  const valid = items.length > 0 && !!note.trim() && (!dismiss || !!reason);
  async function submit() {
    if (!valid || busy || receipt) return;
    setBusy(true); setError('');
    try {
      const result = await aiQaService.resolve({ action, note: note.trim(), ...(dismiss ? { reason } : {}), items });
      onSaved(result);
      if (result.failed.length) setReceipt(`${result.succeeded.length} completed. ${result.failed.map(f => `WH${f.warehouse_id}: ${f.message}`).join(' ')}`);
      else onClose();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  if (receipt) return <Modal open title="Review results" onCancel={onClose} footer={<Button onClick={onClose}>Done</Button>}>
    <Alert type="warning" role="alert" message={receipt} />
  </Modal>;
  return <Modal open title={`${dismiss ? 'Dismiss' : 'Approve'} ${items.length} reviews?`} onCancel={onClose} closable={!busy} keyboard={!busy} maskClosable={false}
    onOk={submit} confirmLoading={busy} cancelButtonProps={{ disabled: busy }} okText={`Confirm ${dismiss ? 'dismissal' : 'approval'}`} okButtonProps={{ disabled: !valid }}>
    <p>{dismiss ? 'Dismiss all flags on the selected warehouses. Their original findings and your reason remain in the history.' : 'Approve all AI flags on the selected warehouses. Employee assignment still requires confirmation in each review.'}</p>
    {dismiss && <Select aria-label="Bulk dismissal reason" value={reason || undefined} placeholder="Choose a reason" onChange={setReason} options={[
      ['INCORRECT', 'Incorrect flags'], ['NOT_ACTIONABLE', 'Not actionable'], ['DUPLICATE', 'Duplicate issues'], ['INSUFFICIENT_EVIDENCE', 'Insufficient evidence'], ['OUT_OF_SCOPE', 'Outside scope']
    ].map(([value, label]) => ({ value, label }))} />}
    <label className="fr-label">Review comment<Input.TextArea aria-label="Bulk review comment" value={note} onChange={e => setNote(e.target.value)} maxLength={500} /></label>
    {error && <Alert type="error" role="alert" message={error} />}
  </Modal>;
}
