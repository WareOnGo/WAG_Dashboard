import { useEffect, useState } from 'react';
import { Alert, Button, Select } from 'antd';
import { aiQaService } from '../../services/aiQaService';
import { REVIEW_STAGES } from './aiQaStages';
import EmployeeFilter from './EmployeeFilter';
import useReviewFilterOptions from './useReviewFilterOptions';
const split = value => value ? value.split(',') : [];
export default function ReviewQueueFilters({ filters, onStageChange, defaultStage, includeAiStages = true }) {
  const [counts, setCounts] = useState({}), [countError, setCountError] = useState(''), [revision, setRevision] = useState(0);
  const { options, loading, error: optionsError } = useReviewFilterOptions(revision);
  const error = optionsError || countError;
  const selected = filters.reviewFilters || {};
  const query = JSON.stringify({ ...filters.queryParams, reviewStage: undefined });
  useEffect(() => {
    const controller = new AbortController();
    setCountError('');
    setCounts({});
    const timer = setTimeout(() => aiQaService.stageCounts(JSON.parse(query), controller.signal)
      .then(data => { if (!controller.signal.aborted) setCounts(data); })
      .catch(e => { if (!controller.signal.aborted) setCountError(e.message); }), 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, revision]);
  useEffect(() => {
    const listener = () => setRevision(n => n + 1);
    window.addEventListener('warehouse-field-review-updated', listener);
    return () => window.removeEventListener('warehouse-field-review-updated', listener);
  }, []);
  function update(key, value) {
    filters.setReviewFilters(current => { const next = { ...current }; if (value) next[key] = value; else delete next[key]; return next; });
    if (key === 'reviewStage') onStageChange?.(value);
  }
  return <>
    <div className="fr-queue-review-filters" role="group" aria-label="Warehouse review filters">
      <EmployeeFilter label="Entered by" multiple loading={loading} error={optionsError} value={split(selected.enteredBy)} onChange={v => update('enteredBy', v.join(','))} options={options.employees || []} />
      <div className="fr-queue-review-filter"><label>Sent for review by</label><Select aria-label="Sent for review by" mode="multiple" allowClear showSearch optionFilterProp="label" maxTagCount="responsive"
        placeholder="All senders" loading={loading} notFoundContent={loading ? 'Loading senders…' : undefined} value={split(selected.sentBy)} onChange={v => update('sentBy', v.join(','))} options={options.senders || []} /></div>
      <div className="fr-queue-review-filter"><label>Review stage</label><Select aria-label="Review stage" allowClear placeholder="All stages" value={selected.reviewStage || defaultStage}
        onChange={v => update('reviewStage', v)} options={REVIEW_STAGES.filter(stage => includeAiStages || ['employee', 'verify', 'previous'].includes(stage.value)).map(stage => ({ value: stage.value, label: `${stage.label} (${counts[stage.value] ?? '…'})` }))} /></div>
      <div className="fr-queue-review-filter"><label>Reviewed status</label><Select aria-label="Reviewed status" allowClear placeholder="Any review status" value={selected.reviewedStatus}
        onChange={v => update('reviewedStatus', v)} options={[{ value: 'reviewed', label: 'Reviewed' }, { value: 'not_reviewed', label: 'Not reviewed' }]} /></div>
    </div>
    {error && <Alert type="warning" message={`Review filters unavailable: ${error}`} action={<Button onClick={() => setRevision(n => n + 1)}>Retry filters</Button>} />}
  </>;
}
