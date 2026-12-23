import { useContext, useId, useState } from 'react';
import { App, Button, Dropdown, Tag } from 'antd';
import { ClockCircleOutlined, EllipsisOutlined, FileSearchOutlined, RedoOutlined, SendOutlined } from '@ant-design/icons';
import { AiReviewContext } from './AiReviewContext';
import { aiQaService } from '../../services/aiQaService';
import { aiQaStage } from './aiQaStages';
import './AiReviewControls.css';

const exclusionLabels = { SKIPPED_BROKER: 'Broker listing', SKIPPED_WAREHOUSE_TYPE: 'Outside QA scope' };

export default function AiReviewControls({ warehouse }) {
  const context = useContext(AiReviewContext);
  const reasonId = useId();
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  if (!context) return null;
  const status = context.summaries[warehouse.id];
  const review = status?.review;
  const activeReview = review && ['AI_REVIEW', 'APPROVED', 'ASSIGNED'].includes(review.stage);
  const reason = status?.exclusion && (exclusionLabels[status.exclusion] || 'Ineligible');
  async function send() {
    if (busy || !status || reason || status.pending || activeReview) return;
    setBusy(true);
    try { const result = await aiQaService.createRun([warehouse.id]); context.sent(warehouse.id, result.summary); }
    catch (e) { message.error(e.message); }
    finally { setBusy(false); }
  }
  if (!context.isAdmin && !review) return null;
  const reasonLabel = reason && <span className="aiq-dashboard-controls__reason" id={reasonId}>{reason}</span>;
  const menuItems = [];
  if (review && status.pending) menuItems.push({
    key: 'previous', label: 'View previous AI review', icon: <FileSearchOutlined aria-hidden="true" />,
    onClick: () => context.open(warehouse),
  });
  if (review && !activeReview && !status.pending && !reason) menuItems.push({
    key: 'rerun', label: 'Run AI review again', icon: <RedoOutlined aria-hidden="true" />,
    disabled: busy, onClick: send,
  });
  return <div className="aiq-dashboard-controls" role="group" aria-label={`Warehouse WH${warehouse.id} review`} onClick={e => e.stopPropagation()}>
    {context.isAdmin ? <>
      {review && !status.pending && <div className="aiq-dashboard-controls__status">
        <Tag color={aiQaStage(review.stage).color}>{aiQaStage(review.stage).label}</Tag>
        <span>{review.flag_count} {review.flag_count === 1 ? 'flag' : 'flags'}</span>
        {reasonLabel}
      </div>}
      <div className="aiq-dashboard-controls__toolbar">
        {status?.pending ? (
          <span className="aiq-dashboard-controls__queued" role="status">
            <ClockCircleOutlined aria-hidden="true" /> AI review queued
            {reasonLabel}
          </span>
        ) : review ? (
          <Button className="aiq-dashboard-controls__action" icon={<FileSearchOutlined aria-hidden="true" />}
            disabled={busy} onClick={() => context.open(warehouse)}>
            {review.stage === 'AI_REVIEW' ? 'Review findings' : 'View AI review'}
          </Button>
        ) : (
          <Button className="aiq-dashboard-controls__action" icon={<SendOutlined aria-hidden="true" />}
            aria-label="Send to AI review" aria-describedby={reason ? reasonId : undefined}
            loading={busy} disabled={!status || busy || !!reason} onClick={send}>
            <span>Send to AI review</span>
            {reasonLabel}
          </Button>
        )}
        {menuItems.length > 0 && <Dropdown trigger={['click']} menu={{ items: menuItems }}>
          <Button className="aiq-dashboard-controls__more" type="text" icon={<EllipsisOutlined aria-hidden="true" />} aria-label={`More review actions for WH${warehouse.id}`} aria-haspopup="menu" disabled={!status || busy} />
        </Dropdown>}
      </div>
    </> : review && <span>AI review: {aiQaStage(review.stage).label}</span>}
  </div>;
}
