import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Dropdown, Empty, Input, Select, Tag } from 'antd';
import { CloseOutlined, DownOutlined, FileAddOutlined, FilterOutlined, SearchOutlined } from '@ant-design/icons';
import { aiQaService } from '../../services/aiQaService';
import { warehouseService } from '../../services/warehouseService';
import ResponsiveModal from '../ResponsiveModal';
import CardView from '../CardView';
import ListingPagination from '../ListingPagination';
import { useViewport } from '../../hooks/useViewport';
import { snapshotWarehouse } from './aiQaReviewDraft';
import { aiQaStage } from './aiQaStages';
import AiQaReviewDialog from './AiQaReviewDialog';
import ReviewAdminFilter from './ReviewAdminFilter';
import SendQaDialog from './SendQaDialog';
import BulkQaDialog from './BulkQaDialog';
import BulkResolveDialog from './BulkResolveDialog';
import WarehouseFilterBar from '../WarehouseFilterBar';
import useWarehouseFilters from '../../hooks/useWarehouseFilters';
import { pasteAsOneLine } from '../../utils/pasteLines';
import './aiQa.css';

export default function AiQaStage({ onCountChange, reviewerEmail = '', onReviewerChange, onClearFilters, filters: suppliedFilters, reviewFilters }) {
  const ownFilters = useWarehouseFilters();
  const filters = suppliedFilters || ownFilters;
  const sharedQuery = JSON.stringify(filters.queryParams);
  const [sort, setSort] = useState('newest'), [selected, setSelected] = useState([]), [bulkAction, setBulkAction] = useState(null), [filtersOpen, setFiltersOpen] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);
  const { isMobile } = useViewport();
  const resultsRef = useRef(null);
  const [pageSize, setPageSize] = useState(20);
  const [config, setConfig] = useState(null),
    [runs, setRuns] = useState([]),
    [runId, setRunId] = useState('');
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0),
    [whid, setWhid] = useState(null),
    [search, setSearch] = useState(''),
    [showHistory, setShowHistory] = useState(false);
  const [sendMode, setSendMode] = useState(null);
  const [job, setJob] = useState(null);
  const [jobError, setJobError] = useState('');
  const [page, setPage] = useState(1),
    [searchTerm, setSearchTerm] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [reviewers, setReviewers] = useState([]);
  const [reviewersLoading, setReviewersLoading] = useState(false);
  const [reviewersError, setReviewersError] = useState('');
  useEffect(() => { setSelected([]); setPage(1); }, [sharedQuery, sort]);
  useEffect(() => { setSelected([]); }, [page, runId, searchTerm, reviewerEmail, showHistory]);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchTerm(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  const refresh = useCallback(() => { setRevision(n => n + 1); window.dispatchEvent(new Event('warehouse-field-review-updated')); }, []);
  useEffect(() => { setPage(1); }, [reviewerEmail]);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([aiQaService.config(controller.signal), aiQaService.runs(controller.signal)])
      .then(([c, saved]) => {
        if (controller.signal.aborted) return;
        setConfig(c);
        setRuns(saved);
        setRunId((current) => current || saved[0]?.id || '');
        setJob((current) => current || saved.find((run) => run.status === 'RUNNING') || null);
        if (!saved.length) setLoading(false);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => {
      controller.abort();
    };
  }, [revision]);
  useEffect(() => {
    if (!runId) return;
    const controller = new AbortController();
    setReviewers([]);
    setReviewersLoading(true);
    setReviewersError('');
    aiQaService.reviewers(runId, controller.signal)
      .then(people => { if (!controller.signal.aborted) setReviewers(people); })
      .catch(e => { if (!controller.signal.aborted) setReviewersError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setReviewersLoading(false); });
    return () => controller.abort();
  }, [runId, revision]);
  useEffect(() => {
    if (!runId) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    aiQaService
      .list(runId, controller.signal, { ...JSON.parse(sharedQuery), page, limit: pageSize, stage: JSON.parse(sharedQuery).reviewStage || (showHistory ? 'all' : 'AI_REVIEW'), search: searchTerm, sort, ...(reviewerEmail ? { reviewerEmail } : {}) })
      .then(async (result) => {
        if (controller.signal.aborted) return;
        // Use the same bounded warehouse read as the dashboard/PPT picker so
        // cards and the details gallery receive the real media/variant metadata.
        const ids = [...new Set(result.warehouses.map((row) => row.warehouse_id))];
        let warehouses = [];
        if (ids.length) {
          try {
            warehouses = await warehouseService.getByIds(ids, { signal: controller.signal });
          } catch (error) {
            if (controller.signal.aborted) return;
            if ([401, 403].includes(error.response?.status || error.status)) throw error;
            // Saved evidence remains useful during a source/media outage.
          }
        }
        if (controller.signal.aborted) return;
        const warehouseById = Object.fromEntries(warehouses.map((warehouse) => [warehouse.id, warehouse]));
        const unavailableIds = ids.filter((id) => !warehouseById[id]);
        setData({ ...result, warehouseById, unavailableIds });
        if (page > Math.max(1, Math.ceil(result.total / pageSize)))
          setPage(Math.max(1, Math.ceil(result.total / pageSize)));
        aiQaService
          .summary(controller.signal, { ...JSON.parse(sharedQuery), reviewStage: undefined, ...(reviewerEmail ? { reviewerEmail } : {}) })
          .then((summary) => {
            if (!controller.signal.aborted) {
              onCountChange(summary.pending_warehouses);
              setRuns((current) =>
                current.map((run) =>
                  run.id === 'inbox'
                    ? { ...run, warehouse_count: summary.pending_reviews ?? summary.pending_warehouses }
                    : run
                )
              );
            }
          })
          .catch(() => {});
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e.message);
          setData(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [runId, revision, onCountChange, page, pageSize, showHistory, searchTerm, reviewerEmail, sharedQuery, sort]);
  const jobId = job?.id;
  useEffect(() => {
    if (!jobId || jobError) return;
    const controller = new AbortController();
    let timer;
    const poll = async () => {
      try {
        const result = await aiQaService.processRun(jobId, controller.signal);
        if (controller.signal.aborted) return;
        if (['COMPLETED', 'PARTIAL'].includes(result.status)) {
          const saved = await aiQaService.runs(controller.signal);
          if (controller.signal.aborted) return;
          setRuns(saved);
          setRunId('inbox');
          setPage(1);
          setJob(saved.find((run) => run.status === 'RUNNING') || null);
          setShowHistory(false);
          refresh();
        } else if (result.status === 'FAILED') {
          setJob(null);
          setError(result.error || 'The QA batch failed.');
        } else {
          setJob(result);
          timer = setTimeout(poll, 2000);
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          setJobError(e.message);
          if ([401, 403].includes(e.status)) {
            setData(null);
            setWhid(null);
          }
        }
      }
    };
    poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [jobId, jobError, refresh]);

  const run = runs.find((r) => r.id === runId);
  const adminLabel = showHistory ? 'Admin / reviewer' : 'Reviewed by';
  const activeFilterCount = Number(!!search) + Number(!!reviewerEmail) + Number(!!runId && runId !== 'inbox') + Object.keys(filters.queryParams).filter(key => key !== 'search').length;
  const clearAllFilters = () => {
    setSearch('');
    setSearchTerm('');
    filters.clearFilters();
    onReviewerChange('');
    onClearFilters?.();
    setRunId('inbox');
    setPage(1);
  };
  const rows = data?.warehouses || [];
  const selectedRows = rows.filter(row => row.stage === 'AI_REVIEW' && selected.includes(`${row.run_id}:${row.warehouse_id}`));
  const metrics = data?.metrics || {};
  const cardRows = rows.map((row) => ({
    ...snapshotWarehouse(row, data.warehouseById[row.warehouse_id]),
    _qaReview: row
  }));
  const cardProps = (warehouse) => {
    const review = warehouse._qaReview;
    const machine = review.candidates.filter((candidate) => candidate.source === 'MACHINE').length;
    const human = review.candidates.length - machine;
    const stage = aiQaStage(review.queue_stage || review.stage);
    return {
      contactContent: null,
      statusContent: <Tag color={stage.color}>{stage.label}</Tag>,
      metaInfo: (
        <div className="fr-stack aiq-card-meta">
          {review.stage === 'AI_REVIEW' && <Checkbox aria-label={`Select WH${review.warehouse_id}`} checked={selected.includes(`${review.run_id}:${review.warehouse_id}`)}
            onChange={e => setSelected(current => e.target.checked ? [...current, `${review.run_id}:${review.warehouse_id}`] : current.filter(key => key !== `${review.run_id}:${review.warehouse_id}`))}>Select review</Checkbox>}
          <span>Entered by: {review.entered_by || 'Not recorded'}</span>
          <span>{review.waiting_days ?? 0} days {review.stage === 'AI_REVIEW' ? 'waiting for review' : 'to review'}</span>
          {review.sent_by && <span>Sent by: {review.sent_by.id === 'warehouse-qa-cron' ? 'Auto' : review.sent_by.name}</span>}
          <span>
            {review.candidates.length} flagged fields · {review.checks.length} checks
          </span>
          <div className="aiq-tags">
            {!!machine && (
              <span className="aiq-source aiq-source--machine">
                {machine} AI {machine === 1 ? 'flag' : 'flags'}
              </span>
            )}
            {!!human && (
              <span className="aiq-source aiq-source--admin">
                {human} human {human === 1 ? 'flag' : 'flags'}
              </span>
            )}
          </div>
          {review.source_captured_at_utc && (
            <small>Snapshot: {new Date(review.source_captured_at_utc).toLocaleString('en-IN')}</small>
          )}
          {!data.warehouseById[review.warehouse_id] && <small>Source unavailable · saved review only</small>}
        </div>
      ),
      actions: (
        <Button
          type="primary"
          block
          aria-label={'Review AI flags for WH' + review.warehouse_id}
          onClick={() =>
            setWhid({
              id: review.warehouse_id,
              run: review.run_id || runId,
              warehouse: data.warehouseById[review.warehouse_id],
              sourceUnavailable: !data.warehouseById[review.warehouse_id]
            })
          }
        >
          {review.stage === 'AI_REVIEW' ? 'Review flags' : 'View review'}
        </Button>
      )
    };
  };
  function changePage(nextPage, nextSize) {
    setPage(nextSize === pageSize ? nextPage : 1);
    setPageSize(nextSize);
    if (isMobile) resultsRef.current?.scrollIntoView({ block: 'start' });
  }
  const filterButton = <Button icon={<FilterOutlined />} aria-label="Filters" aria-expanded={filtersOpen}
    aria-controls="ai-review-filters" onClick={() => setFiltersOpen(value => !value)} type={filtersOpen ? 'primary' : 'default'}>Filters</Button>;
  const reviewContent = <>
    {reviewFilters}
    <div className="fr-queue-review-filters">
      <div className="fr-queue-review-filter"><label>Sort reviews</label><Select aria-label="Sort reviews" value={sort} onChange={setSort} options={[
        ['oldest', 'Oldest first'], ['newest', 'Newest first'], ['most_flags', 'Most flags'], ['least_flags', 'Least flags']
      ].map(([value, label]) => ({ value, label }))} /></div>
      <ReviewAdminFilter label={adminLabel} value={reviewerEmail} onChange={onReviewerChange} reviewers={reviewers} loading={reviewersLoading} />
    </div>
    {reviewersError && <Alert role="alert" type="error" showIcon message={`Admin suggestions unavailable: ${reviewersError}`} action={<Button onClick={refresh}>Retry suggestions</Button>} />}
  </>;
  return (
    <section className="aiq-stage" aria-label="AI flags stage">
      {error && (
        <Alert
          showIcon
          role="alert"
          type="error"
          message={error}
          action={<Button onClick={runId ? refresh : () => window.location.reload()}>Retry</Button>}
        />
      )}
      {job && (
        <Alert
          showIcon
          type={jobError ? 'error' : 'info'}
          message={jobError ? 'QA progress could not be updated.' : 'Running warehouse QA…'}
          description={jobError || 'Progress is saved. Reopening this page resumes unfinished batches.'}
          action={jobError && <Button onClick={() => setJobError('')}>Resume QA</Button>}
        />
      )}
      {!!data?.unavailableIds?.length && (
        <Alert
          type="warning"
          showIcon
          message="Some source records or photos are unavailable. Their saved reviews remain visible; assignment is disabled for those records."
          action={<Button onClick={refresh}>Retry source</Button>}
        />
      )}
      {(run?.status === 'PARTIAL' ||
        rows.some(
          (row) => row.coverage?.ai_status === 'FAILED' || row.coverage?.ai_status === 'POLICY_CHANGED'
        )) && (
        <Alert
          showIcon
          type="warning"
          message="Some AI evaluations failed. Their checks remain not evaluated and need a retry."
        />
      )}
      <div className="fr-queue-toolbar">
        <div className="fr-queue-search">
          <Input
            aria-label="Search AI flags"
            prefix={<SearchOutlined />}
            placeholder="Search name, place, ID or phone, or paste IDs"
            value={search}
            onChange={(e) => { setSearch(e.target.value); filters.setSearchText(e.target.value); }}
            onPaste={e => pasteAsOneLine(e, search, value => { setSearch(value); filters.setSearchText(value); })}
            allowClear
          />
          {!isMobile && filterButton}
        </div>
        <div className="fr-queue-actions">
          {isMobile && filterButton}
          <Dropdown trigger={['click']} placement="bottomRight" autoFocus menu={{
            items: [
              { key: 'ids', label: 'Enter IDs or upload a file', icon: <FileAddOutlined aria-hidden="true" />, disabled: !config || !!job },
              { key: 'filters', label: 'Select by filters', icon: <FilterOutlined aria-hidden="true" /> },
            ],
            onClick: ({ key }) => setSendMode(key),
          }}>
            <Button type="primary" aria-haspopup="menu">Send to AI review <DownOutlined aria-hidden="true" /></Button>
          </Dropdown>
          <Button type="text" aria-label="Review stats" onClick={() => setDetailsOpen(true)}>
            {isMobile ? 'Stats' : 'Review stats'}
          </Button>
        </div>
      </div>
      {!!activeFilterCount && <div className="applied-filters" aria-label="Applied filters">
          <span role="status">{activeFilterCount} active {activeFilterCount === 1 ? 'filter' : 'filters'}</span>
          <Button type="link" onClick={clearAllFilters}>Clear All Filters</Button>
      </div>}
      <div id="ai-review-filters" hidden={!filtersOpen}>
        {filtersOpen && <WarehouseFilterBar filters={filters} reviewContent={reviewContent} additionalFilterCount={Number(!!reviewerEmail)} onClear={clearAllFilters} />}
      </div>
      {reviewerEmail && <p className="fr-help">Showing reviews with saved review actions by this admin. Automated flags have no admin until someone reviews them.</p>}
      {showHistory && (
        <div className="fr-row">
          <Tag>All AI reviews</Tag>
          <Button type="link" onClick={() => { setShowHistory(false); filters.setReviewFilters(current => { const next = { ...current }; delete next.reviewStage; return next; }); setPage(1); }}>
            Back to pending reviews
          </Button>
        </div>
      )}
      {runId && runId !== 'inbox' && (
        <Tag
          closable
          onClose={() => {
            setRunId('inbox');
            setPage(1);
          }}
        >
          Batch: {new Date(run?.generated_at_utc).toLocaleString('en-IN')}
        </Tag>
      )}
      {bulkResult && <Alert type={bulkResult.failed.length ? 'warning' : 'success'} message={`${bulkResult.succeeded.length} reviews updated; ${bulkResult.failed.length} need attention.`} />}
      <div className="aiq-legend">
        <span>
          <i className="aiq-dot aiq-dot--machine" />
          AI flags
        </span>
        <span>
          <i className="aiq-dot aiq-dot--admin" />
          Human flags
        </span>
        <span>
          {data?.total ?? rows.length} reviews · {data?.flagged_columns ?? 0} flags
        </span>
      </div>
      <div className="fr-queue-results dashboard-card-results" ref={resultsRef}>
        {!error &&
          (!loading && !rows.length ? (
            <Empty description={activeFilterCount ? 'No AI reviews match these filters.' : showHistory ? 'No PEB or Shed evaluations in this review history.' : 'No PEB or Shed warehouses awaiting AI review.'} />
          ) : (
            <CardView
              warehouses={cardRows}
              loading={loading}
              paginated={false}
              getCardProps={cardProps}
              getRowKey={(warehouse) => `${warehouse._qaReview.run_id}:${warehouse.id}`}
            />
          ))}
        {((data?.total || 0) > pageSize || (!isMobile && pageSize !== 20 && (data?.total || 0) > 0)) && (
          <ListingPagination
            current={page}
            pageSize={pageSize}
            total={data?.total || 0}
            onChange={changePage}
            pageSizeOptions={[10, 20, 50, 100]}
            disabled={loading}
          />
        )}
      </div>
      {!!selectedRows.length && (
        <div className="aiq-selection" role="group" aria-label="Selected reviews">
          <span role="status" aria-atomic="true">{selectedRows.length} selected</span>
          <Button type="primary" aria-label="Approve selected" onClick={() => setBulkAction('approve')}>Approve</Button>
          <Button type="text" aria-label="Dismiss selected" onClick={() => setBulkAction('dismiss')}>Dismiss</Button>
          <Button type="text" icon={<CloseOutlined />} aria-label="Clear selection" title="Clear selection" onClick={() => setSelected([])} />
        </div>
      )}
      {detailsOpen && (
        <ResponsiveModal
          visible
          title="Review stats & history"
          onClose={() => setDetailsOpen(false)}
          maxWidth="760px"
          className="aiq-modal"
        >
          <label className="fr-label" htmlFor="aiq-run">
            QA batch
          </label>
          <Select
            id="aiq-run"
            className="aiq-run-select"
            aria-label="QA run"
            value={runId}
            onChange={(id) => {
              setRunId(id);
              setPage(1);
              setWhid(null);
              setData(null);
            }}
            options={runs.map((r) => ({
              value: r.id,
              label:
                r.id === 'inbox'
                  ? 'All batches'
                  : `${r.eligible_warehouse_count ?? r.warehouse_count} PEB and Shed warehouses · ${new Date(r.generated_at_utc).toLocaleString('en-IN')}`
            }))}
          />
          <p className="fr-help">
            Field decisions in the current view.
          </p>
          {!showHistory && (
            <Button disabled={!runId} onClick={() => { setShowHistory(true); filters.setReviewFilters(current => { const next = { ...current }; delete next.reviewStage; return next; }); setPage(1); setDetailsOpen(false); }}>
              View review history
            </Button>
          )}
          <div className="aiq-metrics">
            {[
              ['Awaiting decision', metrics.pending],
              ['Approved', metrics.accepted],
              ['Incorrect flags', metrics.rejected_incorrect],
              ['Missed by AI', metrics.admin_found_misses],
              ['Not covered', metrics.coverage_gaps],
              ['Reviewed clean', metrics.reviewed_clean_columns]
            ].map(([label, count]) => (
              <div className="aiq-metric" key={label}>
                <span>{label}</span>
                <strong>{count ?? '—'}</strong>
              </div>
            ))}
          </div>
          <p className="fr-help">
            Only “Incorrect” rejections count as false positives. A miss must identify an evaluated check;
            uncovered issues are coverage gaps. Unreviewed fields do not count as clean.
          </p>
          <p className="fr-help">
            Model: {config?.model} · SOP {config?.profile?.policy_version} ·{' '}
            {config?.source === 'pilot' ? 'Imported snapshots' : 'Fresh warehouse snapshots'}. Assignments are{' '}
            {config?.handoff_mode === 'FIELD_REVIEW'
              ? 'sent to the employee review queue after approval.'
              : 'staged locally.'}
          </p>
        </ResponsiveModal>
      )}
      {whid && config && (
        <AiQaReviewDialog
          key={`${whid.run}:${whid.id}`}
          runId={whid.run}
          whid={whid.id}
          config={config}
          warehouse={whid.warehouse}
          sourceUnavailable={whid.sourceUnavailable}
          onClose={() => setWhid(null)}
          onSaved={refresh}
        />
      )}
      {sendMode === 'ids' && <SendQaDialog open onClose={() => setSendMode(null)} onSent={result => { if (result.queued) { setJob(result); setJobError(''); } refresh(); }} />}
      {sendMode === 'filters' && <BulkQaDialog open initialFilters={filters.queryParams} onClose={() => setSendMode(null)} onSent={refresh} />}
      {bulkAction && <BulkResolveDialog action={bulkAction} rows={selectedRows}
        onClose={() => { setBulkAction(null); setSelected([]); }} onSaved={result => { setBulkResult(result); refresh(); }} />}
    </section>
  );
}
