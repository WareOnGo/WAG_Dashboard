import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Modal } from 'antd';
import { useAuth } from '../../contexts/AuthContext';
import { canManageFieldReviews, fieldReviewAccessKey } from '../../utils/fieldReviewPermissions';
import { aiQaService } from '../../services/aiQaService';
import { AiReviewContext } from './AiReviewContext';
import AiQaReviewDialog from './AiQaReviewDialog';
import SendSummary from './SendSummary';

export function AiReviewProvider({ warehouses, children }) {
  const { user } = useAuth();
  if (!canManageFieldReviews(user)) return <AiReviewContext.Provider value={null}>{children}</AiReviewContext.Provider>;
  const key = `${fieldReviewAccessKey(user)}:${user?.isAdmin}`;
  return <Provider key={key} user={user} warehouses={warehouses}>{children}</Provider>;
}
function Provider({ user, warehouses, children }) {
  const [summaries, setSummaries] = useState({}), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  const [review, setReview] = useState(null), [config, setConfig] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const ids = warehouses.map(w => w.id).filter(Number.isInteger).join(',');
  const sourceRevisions = warehouses.map(w => `${w.id}:${w.review_revision || ''}`).join(',');
  const refresh = useCallback(() => window.dispatchEvent(new Event('warehouse-field-review-updated')), []);
  useEffect(() => {
    const listener = () => setRevision(n => n + 1);
    window.addEventListener('warehouse-field-review-updated', listener);
    return () => window.removeEventListener('warehouse-field-review-updated', listener);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setSummaries({}); setError('');
    if (ids) aiQaService.summaries(ids.split(',').map(Number), controller.signal)
      .then(rows => { if (!controller.signal.aborted) setSummaries(Object.fromEntries(rows.map(r => [r.warehouse_id, r]))); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [ids, sourceRevisions, revision]);
  const pending = Object.values(summaries).filter(s => s.pending).map(s => s.run_id).sort().join(',');
  useEffect(() => {
    if (!pending || !user?.isAdmin) return;
    const controller = new AbortController();
    let timer;
    async function poll() {
      try {
        let completed = false;
        for (const run of new Set(pending.split(','))) {
          const status = await aiQaService.processRun(run, controller.signal);
          completed ||= ['COMPLETED', 'PARTIAL'].includes(status.status);
        }
        if (!controller.signal.aborted) timer = setTimeout(() => completed ? refresh() : setRevision(n => n + 1), 1500);
      } catch (e) { if (!controller.signal.aborted) setError(e.message); }
    }
    poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [pending, user?.isAdmin, refresh]);
  async function open(warehouse) {
    try { const c = config || await aiQaService.config(); setConfig(c); setReview({ warehouse, run: summaries[warehouse.id].review.run_id }); }
    catch (e) { setError(e.message); }
  }
  function sent(warehouseId, summary) { setReceipt({ warehouseId, summary }); refresh(); }
  return <AiReviewContext.Provider value={{ summaries, refresh, open, sent, isAdmin: user?.isAdmin === true }}>
    {error && user?.isAdmin && <Alert type="warning" message={`AI review status unavailable: ${error}`} action={<Button onClick={refresh}>Retry review status</Button>} />}
    {children}
    {review && user?.isAdmin && <AiQaReviewDialog key={`${review.run}:${review.warehouse.id}`} runId={review.run} whid={review.warehouse.id} warehouse={review.warehouse} config={config} onClose={() => setReview(null)} onSaved={refresh} />}
    {receipt && user?.isAdmin && <Modal title={`AI review send · WH${receipt.warehouseId}`} open onCancel={() => setReceipt(null)} footer={<Button onClick={() => setReceipt(null)}>Done</Button>}><SendSummary summary={receipt.summary} /></Modal>}
  </AiReviewContext.Provider>;
}
