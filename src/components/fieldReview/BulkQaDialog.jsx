import { useEffect, useId, useRef, useState } from 'react';
import { Alert, Button, Input, Modal, Select } from 'antd';
import { CheckCircleOutlined, InfoCircleOutlined, SearchOutlined, SendOutlined } from '@ant-design/icons';
import { aiQaService } from '../../services/aiQaService';
import EmployeeFilter from './EmployeeFilter';
import useReviewFilterOptions from './useReviewFilterOptions';
import SendSummary, { SendBreakdown } from './SendSummary';
import './BulkQaDialog.css';

const filterKeys = ['enteredBy', 'city', 'micromarket', 'enteredFrom', 'enteredTo'];
const warehouseCount = n => `${n} warehouse${n === 1 ? '' : 's'}`;
const choices = (values = []) => values.map(value => ({ value, label: value }));

function BulkPreview({ preview, filtered }) {
  const { count, matched, summary } = preview;
  const result = useRef(null);
  useEffect(() => {
    result.current?.scrollIntoView?.({ block: 'nearest' });
  }, [preview]);
  if (!matched) {
    return <div ref={result} className="bulk-qa__result" role="status">
      <SearchOutlined aria-hidden="true" />
      <div>
        <strong>{filtered ? 'No warehouses match these filters' : 'No warehouses found'}</strong>
        <p>{filtered ? 'Try a wider date range or clear a filter.' : 'There are no warehouses to check right now.'}</p>
      </div>
    </div>;
  }
  const ready = count === matched ? warehouseCount(count) : `${count} of ${matched} warehouses`;
  return <div ref={result} className={`bulk-qa__result${count ? ' bulk-qa__result--ready' : ''}`}>
    {count ? <CheckCircleOutlined aria-hidden="true" /> : <InfoCircleOutlined aria-hidden="true" />}
    <div>
      <div role="status">
        <strong>{count ? `${ready} ready` : 'No eligible warehouses'}</strong>
        <p>{count ? 'Only this selection will be sent. Any that become ineligible will be skipped.'
          : `${warehouseCount(matched)} matched. See the reasons below.`}</p>
      </div>
      <SendBreakdown summary={summary} preview />
    </div>
  </div>;
}

export default function BulkQaDialog({ open, onClose, onSent, initialFilters = {} }) {
  const id = useId();
  const [filters, setFilters] = useState(() => Object.fromEntries(
    filterKeys.filter(key => initialFilters[key]).map(key => [key, initialFilters[key]])
  ));
  const [revision, setRevision] = useState(0);
  const { options, loading, error: optionsError } = useReviewFilterOptions(revision);
  const [preview, setPreview] = useState(null);
  const [outcome, setOutcome] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const filtered = Object.values(filters).some(Boolean);
  const invalidDates = Boolean(filters.enteredFrom && filters.enteredTo && filters.enteredFrom > filters.enteredTo);
  const canSend = preview?.count > 0;

  function update(next) {
    setFilters(next);
    setPreview(null);
    setError('');
  }

  async function check() {
    setBusy(true);
    setError('');
    setPreview(null);
    try {
      setPreview(await aiQaService.preview(filters));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!canSend || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await aiQaService.send(preview.preview_id, preview.count);
      setOutcome(result);
      onSent?.(result);
    } catch (e) {
      if (['QA_PREVIEW_EXPIRED', 'QA_PREVIEW_NOT_FOUND', 'QA_COUNT_CHANGED'].includes(e.code)) setPreview(null);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const footer = <div className="bulk-qa__actions">
    {outcome ? <Button type="primary" onClick={onClose}>Done</Button> : <>
      <Button disabled={busy} onClick={onClose}>Cancel</Button>
      {canSend
        ? <Button key="send" type="primary" icon={<SendOutlined aria-hidden="true" />} loading={busy} onClick={send}>
            {`Send ${warehouseCount(preview.count)}`}
          </Button>
        : <Button key="preview" type="primary" loading={busy} disabled={invalidDates} onClick={check}>
            {preview ? 'Check again' : 'Preview count'}
          </Button>}
    </>}
  </div>;

  return <Modal className="bulk-qa" title="Bulk send to AI review" width={576} centered open={open}
    onCancel={onClose} closable={!busy} keyboard={!busy} maskClosable={false} footer={footer}>
    {outcome ? <div className="bulk-qa__receipt">
      <p>{outcome.queued ? 'AI review will continue in the background.' : 'No warehouses were sent.'}</p>
      <SendSummary summary={outcome.summary} />
    </div> : <>
      <div className="bulk-qa__scope">
        <span>{filtered ? 'Filters' : 'Leave filters blank to check all warehouses.'}</span>
        {filtered && <Button type="link" disabled={busy} onClick={() => update({})}>Clear filters</Button>}
      </div>
      {optionsError && <Alert type="warning" message={optionsError}
        action={<Button onClick={() => setRevision(n => n + 1)}>Retry filters</Button>} />}
      <div className="bulk-qa__fields">
        <EmployeeFilter label="Entered by" multiple loading={loading} error={optionsError} disabled={busy}
          value={filters.enteredBy?.split(',') || []} options={options.employees || []}
          onChange={values => update({ ...filters, enteredBy: values.join(',') || undefined })} />
        <div className="fr-queue-review-filter">
          <label htmlFor={id + '-city'}>City</label>
          <Select id={id + '-city'} allowClear showSearch loading={loading} disabled={busy}
            placeholder="All cities" notFoundContent={loading ? 'Loading cities…' : undefined}
            value={filters.city} options={choices(options.cities)} onChange={city => update({ ...filters, city })} />
        </div>
        <div className="fr-queue-review-filter">
          <label htmlFor={id + '-market'}>Micromarket</label>
          <Select id={id + '-market'} mode="multiple" allowClear showSearch maxTagCount="responsive"
            loading={loading} disabled={busy} placeholder="All micromarkets"
            notFoundContent={loading ? 'Loading micromarkets…' : undefined}
            value={filters.micromarket?.split(',') || []} options={choices(options.micromarkets)}
            onChange={values => update({ ...filters, micromarket: values.join(',') || undefined })} />
        </div>
        <label>Entered from
          <Input type="date" disabled={busy} value={filters.enteredFrom || ''} max={filters.enteredTo}
            onChange={e => update({ ...filters, enteredFrom: e.target.value || undefined })} />
        </label>
        <label>Entered to
          <Input type="date" disabled={busy} value={filters.enteredTo || ''} min={filters.enteredFrom}
            aria-invalid={invalidDates} aria-describedby={invalidDates ? id + '-dates' : undefined}
            onChange={e => update({ ...filters, enteredTo: e.target.value || undefined })} />
        </label>
      </div>
      {invalidDates && <p role="alert" id={id + '-dates'} className="bulk-qa__error">End date must be on or after the start date.</p>}
      {preview ? <BulkPreview preview={preview} filtered={filtered} /> :
        <p className="bulk-qa__hint"><InfoCircleOutlined aria-hidden="true" /> Only warehouses with no previous AI evaluation can be sent.</p>}
      {error && <Alert type="error" role="alert" message={error} />}
    </>}
  </Modal>;
}
