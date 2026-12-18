import { useContext, useState } from 'react';
import { App, Modal } from 'antd';
import { CheckOutlined, MinusOutlined } from '@ant-design/icons';
import { AiReviewContext } from './AiReviewContext';
import { aiQaService } from '../../services/aiQaService';
import './ReviewedChip.css';

export default function ReviewedChip({ warehouse }) {
  const context = useContext(AiReviewContext);
  const { message } = App.useApp();
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!context) return null;
  const status = context.summaries[warehouse.id];
  if (!status && !context.isAdmin) return null;
  const reviewed = status?.reviewed;
  const label = status ? reviewed ? 'Reviewed' : 'Not reviewed' : 'Loading review…';
  const details = reviewed
    ? `Reviewed by ${reviewed.by} on ${new Date(reviewed.at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`
    : 'Not reviewed';
  const className = `reviewed-chip${reviewed ? ' reviewed-chip--reviewed' : ''}`;
  const content = <>{reviewed ? <CheckOutlined aria-hidden="true" /> : <MinusOutlined aria-hidden="true" />} {label}</>;
  if (!context.isAdmin) return <span className={className} title={details}>{content}</span>;

  async function confirm() {
    if (busy || !confirmation) return;
    setBusy(true);
    try {
      if (confirmation.reviewed) await aiQaService.clearStamp(warehouse.id, confirmation.version);
      else await aiQaService.stamp(warehouse.id, confirmation.revision);
      message.success(confirmation.reviewed ? 'Marked not reviewed' : 'Marked as reviewed');
    } catch (error) {
      message.error(error.message);
    } finally {
      setBusy(false);
      setConfirmation(null);
      context.refresh();
    }
  }

  return <span className="reviewed-chip-wrapper" onClick={event => event.stopPropagation()}>
    <button type="button" role="switch" className={className}
      aria-label={`Warehouse ${warehouse.id} reviewed status`} aria-checked={!!reviewed} aria-busy={busy || !status}
      disabled={!status || busy || (reviewed ? !reviewed.version : !warehouse.review_revision)}
      title={`${details}. Click to mark ${reviewed ? 'not reviewed' : 'as reviewed'}.`}
      onClick={() => setConfirmation({ reviewed: !!reviewed, version: reviewed?.version, revision: warehouse.review_revision })}>
      {content}
    </button>
    <Modal title={`Mark WH${warehouse.id} ${confirmation?.reviewed ? 'not reviewed' : 'as reviewed'}?`}
      open={!!confirmation} onCancel={() => setConfirmation(null)} onOk={confirm}
      okText={confirmation?.reviewed ? 'Mark not reviewed' : 'Mark as reviewed'} confirmLoading={busy}
      closable={!busy} maskClosable={!busy} keyboard={!busy} cancelButtonProps={{ disabled: busy }}>
      {confirmation?.reviewed
        ? <p>Remove the Reviewed stamp from this warehouse? The previous review and your change will remain in the audit history.</p>
        : <p>Confirm you checked the warehouse’s basic details. Your name and today’s date will be recorded. Any later warehouse edit clears this badge.</p>}
    </Modal>
  </span>;
}
