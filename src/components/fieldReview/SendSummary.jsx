const labels = { sent: 'Sent', already_in_review: 'Already in review', already_reviewed: 'Already reviewed', not_peb: 'Outside QA scope', broker: 'Broker listing', not_found: 'ID not found' };
export function SendBreakdown({ summary = {}, preview = false }) {
  return Object.entries(summary).filter(([, ids]) => ids.length).map(([key, ids]) => <details key={key}>
    <summary>{preview && key === 'sent' ? 'Ready to send' : labels[key] || key} ({ids.length})</summary>
    <p style={{ overflowWrap: 'anywhere', maxHeight: 180, overflowY: 'auto' }}>{ids.map(id => `WH${id}`).join(', ')}</p>
  </details>);
}

export default function SendSummary({ summary }) {
  if (!summary) return null;
  const sent = summary.sent?.length || 0;
  const skipped = Object.entries(summary).filter(([key]) => key !== 'sent').reduce((sum, [, ids]) => sum + ids.length, 0);
  return <div className="fr-stack" role="status"><strong>{sent} sent · {skipped} not sent</strong>
    <SendBreakdown summary={summary} />
  </div>;
}
