import { useContext, useState } from 'react';
import { App, Button, Modal, Switch, Tag } from 'antd';
import { AiReviewContext } from './AiReviewContext';
import { aiQaService } from '../../services/aiQaService';
import { aiQaStage } from './aiQaStages';
export default function AiReviewControls({ warehouse }) {
  const context = useContext(AiReviewContext);
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false), [stampRevision, setStampRevision] = useState(null);
  if (!context) return null;
  const status = context.summaries[warehouse.id];
  const review = status?.review;
  const reason = status?.exclusion === 'SKIPPED_BROKER' ? 'Broker listing, outside AI review for now' : status?.exclusion ? 'Not PEB, outside AI review for now' : '';
  async function send() {
    setBusy(true);
    try { const result = await aiQaService.createRun([warehouse.id]); context.sent(warehouse.id, result.summary); }
    catch (e) { message.error(e.message); }
    finally { setBusy(false); }
  }
  async function stamp() {
    setBusy(true);
    try { await aiQaService.stamp(warehouse.id, stampRevision); setStampRevision(null); context.refresh(); }
    catch (e) { message.error(e.message); setStampRevision(null); context.refresh(); }
    finally { setBusy(false); }
  }
  return <div className="fr-stack aiq-dashboard-controls" onClick={e => e.stopPropagation()}>
    {status?.reviewed && <Tag color="green">Reviewed · {status.reviewed.by} · {new Date(status.reviewed.at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</Tag>}
    {context.isAdmin ? <>
      <div className="fr-row"><Switch size="small" aria-label={`AI review WH${warehouse.id}`} checked={!!status?.pending || !!review && ['AI_REVIEW', 'APPROVED', 'ASSIGNED'].includes(review.stage)} disabled={!status || busy || !!reason || !!status.pending || !!review && ['AI_REVIEW', 'APPROVED', 'ASSIGNED'].includes(review.stage)} onChange={send} /> <span>AI review</span>
        <Button size="small" disabled={!status || !warehouse.review_revision || busy || !!status.reviewed} onClick={() => setStampRevision(warehouse.review_revision)}>Reviewed</Button>
      </div>
      {review && <Button type="link" size="small" onClick={() => context.open(warehouse)}>{aiQaStage(review.stage).label} · {review.flag_count} flags</Button>}
      {status?.pending && <small>Queued for AI evaluation…</small>}
      {reason && <small>{reason}</small>}
      <Modal title={`Mark WH${warehouse.id} Reviewed?`} open={!!stampRevision} onCancel={() => setStampRevision(null)} onOk={stamp} okText="Mark Reviewed" confirmLoading={busy}>
        <p>Confirm you checked the warehouse’s basic details. Your name and today’s date will be recorded. Any later warehouse edit clears this badge.</p>
      </Modal>
    </> : review && <span>AI review: {aiQaStage(review.stage).label}</span>}
  </div>;
}
