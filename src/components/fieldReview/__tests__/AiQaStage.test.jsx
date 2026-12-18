import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { App } from 'antd';
import AiQaStage from '../AiQaStage';
import { aiQaService } from '../../../services/aiQaService';
import { warehouseService } from '../../../services/warehouseService';
vi.mock('../../../services/aiQaService', () => ({
  aiQaService: {
    config: vi.fn(),
    runs: vi.fn(),
    list: vi.fn(),
    reviewers: vi.fn(),
    summary: vi.fn(),
    options: vi.fn(),
    preview: vi.fn(),
    send: vi.fn(),
    processRun: vi.fn(),
    createRun: vi.fn()
  }
}));
vi.mock('../../../services/warehouseService', () => ({ warehouseService: { getByIds: vi.fn(), getFilterOptions: vi.fn() } }));
vi.mock('../../CardView', () => ({
  default: ({ warehouses, getCardProps }) => (
    <div>
      {warehouses.map((warehouse) => {
        const props = getCardProps(warehouse);
        return (
          <article key={warehouse.id}>
            <h3>Warehouse {warehouse.id}</h3>
            {props.statusContent}
            {props.metaInfo}
            {props.actions}
          </article>
        );
      })}
    </div>
  )
}));
vi.mock('../AiQaReviewDialog', () => ({
  default: ({ whid, sourceUnavailable }) => (
    <div role="dialog">
      Warehouse {whid}: {sourceUnavailable ? 'saved only' : 'source available'}
    </div>
  )
}));
const onCountChange = vi.fn();
function StageHarness({ initialReviewer }) {
  const [reviewerEmail, setReviewerEmail] = useState(initialReviewer);
  return <App><AiQaStage onCountChange={onCountChange} reviewerEmail={reviewerEmail} onReviewerChange={setReviewerEmail} /></App>;
}
const renderStage = (initialReviewer = '') => render(<StageHarness initialReviewer={initialReviewer} />);
async function openSendMenu() {
  fireEvent.click(screen.getByRole('button', { name: 'Send to AI review' }));
  return within(await screen.findByRole('menu'));
}
async function openIdDialog() {
  const menu = await openSendMenu();
  fireEvent.click(menu.getByRole('menuitem', { name: 'Enter IDs or upload a file' }));
  return screen.findByRole('dialog', { name: 'Run warehouse QA' });
}
beforeEach(() => {
  Object.values(aiQaService).forEach(mock => mock.mockReset());
  warehouseService.getByIds.mockReset();
  warehouseService.getFilterOptions.mockReset().mockResolvedValue({ locations: [], warehouseTypes: [] });
  onCountChange.mockReset();
  aiQaService.config.mockResolvedValue({ registry: [], handoff_mode: 'FIELD_REVIEW' });
  aiQaService.options.mockResolvedValue({ cities: ['Pune'] });
  aiQaService.runs.mockResolvedValue([{ id: 'inbox', warehouse_count: 2 }]);
  aiQaService.reviewers.mockResolvedValue([{ email: 'meera@wareongo.com', name: 'Meera Shah' }]);
  aiQaService.list.mockResolvedValue(inbox());
  aiQaService.summary.mockResolvedValue({ pending_warehouses: 2 });
  warehouseService.getByIds.mockResolvedValue([{ id: 1 }, { id: 2 }]);
});

function inbox(total = 2) {
  return {
    warehouses: [1, 2].map((id) => ({
      warehouse_id: id,
      run_id: 'run',
      fields: {},
      stage: 'AI_REVIEW',
      candidates: [],
      checks: []
    })),
    total,
    flagged_columns: 0,
    metrics: {}
  };
}

it('exposes a Filters button and keeps review controls inside its panel', async () => {
  renderStage();
  await screen.findByRole('heading', { name: 'Warehouse 1' });
  const button = screen.getByRole('button', { name: 'Filters', exact: true });
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('combobox', { name: 'Sort reviews' })).not.toBeInTheDocument();
  fireEvent.click(button);
  const panel = screen.getByRole('region', { name: 'Warehouse filters' });
  expect(within(panel).getByRole('combobox', { name: 'Sort reviews' })).toBeInTheDocument();
  expect(within(panel).getByRole('combobox', { name: 'Filter by admin or reviewer' })).toBeInTheDocument();
  fireEvent.click(button);
  expect(screen.queryByRole('combobox', { name: 'Sort reviews' })).not.toBeInTheDocument();
});

it('returns to page one of pending reviews when the reviewer changes', async () => {
  aiQaService.list.mockResolvedValue(inbox(41));
  renderStage();
  await screen.findByRole('heading', { name: 'Warehouse 1' });
  expect(screen.queryByRole('combobox', { name: 'AI review status' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByTitle('2'));
  await waitFor(() => expect(aiQaService.list).toHaveBeenLastCalledWith('inbox', expect.any(AbortSignal), expect.objectContaining({ page: 2 })));
  fireEvent.click(screen.getByRole('button', { name: 'Filters', exact: true }));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Filter by admin or reviewer' }));
  fireEvent.click(await screen.findByText('Meera Shah (meera@wareongo.com)'));
  await waitFor(() => expect(aiQaService.list).toHaveBeenLastCalledWith('inbox', expect.any(AbortSignal), {
    page: 1, limit: 20, sort: 'newest', stage: 'AI_REVIEW', search: '', reviewerEmail: 'meera@wareongo.com'
  }));
  expect(screen.getByText('1 active filter')).toBeInTheDocument();
});

it('keeps reviewer and search when opening history, and clears filters without leaving history', async () => {
  renderStage('meera@wareongo.com');
  await screen.findByRole('heading', { name: 'Warehouse 1' });
  fireEvent.change(screen.getByRole('textbox', { name: 'Search AI flags' }), { target: { value: 'Bhiwandi' } });
  await waitFor(() => expect(aiQaService.list).toHaveBeenLastCalledWith('inbox', expect.any(AbortSignal), expect.objectContaining({ stage: 'AI_REVIEW', reviewerEmail: 'meera@wareongo.com', search: 'Bhiwandi' })));
  fireEvent.click(screen.getByRole('button', { name: 'Review stats' }));
  const history = await screen.findByRole('dialog', { name: 'Review stats & history' });
  fireEvent.click(within(history).getByRole('button', { name: 'View review history' }));
  await waitFor(() => expect(aiQaService.list).toHaveBeenLastCalledWith('inbox', expect.any(AbortSignal), {
    page: 1, limit: 20, sort: 'newest', stage: 'all', search: 'Bhiwandi', reviewerEmail: 'meera@wareongo.com'
  }));
  expect(screen.queryByRole('dialog', { name: 'Review stats & history' })).not.toBeInTheDocument();
  expect(screen.getByText('All AI reviews', { exact: true })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Filters', exact: true }));
  expect(screen.getByText('Admin / reviewer', { exact: true })).toBeInTheDocument();
  expect(aiQaService.reviewers).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(aiQaService.summary).toHaveBeenLastCalledWith(expect.any(AbortSignal), expect.objectContaining({ reviewerEmail: 'meera@wareongo.com' })));
  expect(screen.getByText('2 active filters')).toBeInTheDocument();
  fireEvent.click(within(screen.getByLabelText('Applied filters')).getByRole('button', { name: 'Clear All Filters' }));
  await waitFor(() => expect(aiQaService.list).toHaveBeenLastCalledWith('inbox', expect.any(AbortSignal), { page: 1, limit: 20, sort: 'newest', stage: 'all', search: '' }));
  expect(screen.getByRole('textbox', { name: 'Search AI flags' })).toHaveValue('');
  expect(screen.queryByLabelText('Applied filters')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Back to pending reviews' }));
  await waitFor(() => expect(aiQaService.list).toHaveBeenLastCalledWith('inbox', expect.any(AbortSignal), { page: 1, limit: 20, sort: 'newest', stage: 'AI_REVIEW', search: '' }));
  expect(screen.getByText('Reviewed by', { exact: true })).toBeInTheDocument();
  expect(screen.queryByText('All AI reviews', { exact: true })).not.toBeInTheDocument();
});

it('reopening the page resumes durable pending work without creating another batch', async () => {
  aiQaService.runs
    .mockResolvedValueOnce([{ id: 'inbox' }, { id: 'saved-run', status: 'RUNNING' }])
    .mockResolvedValue([{ id: 'inbox' }, { id: 'saved-run', status: 'COMPLETED' }]);
  aiQaService.processRun.mockResolvedValue({ id: 'saved-run', status: 'COMPLETED' });
  renderStage();
  await waitFor(() =>
    expect(aiQaService.processRun).toHaveBeenCalledWith('saved-run', expect.any(AbortSignal))
  );
  await screen.findByRole('heading', { name: 'Warehouse 1' });
  await waitFor(() => expect(screen.queryByText('Running warehouse QA…')).not.toBeInTheDocument());
  expect(aiQaService.createRun).not.toHaveBeenCalled();
});

it('a lost processing response can resume the same run without re-enqueuing warehouse IDs', async () => {
  aiQaService.runs
    .mockResolvedValueOnce([{ id: 'inbox' }, { id: 'saved-run', status: 'RUNNING' }])
    .mockResolvedValue([{ id: 'inbox' }, { id: 'saved-run', status: 'COMPLETED' }]);
  aiQaService.processRun
    .mockRejectedValueOnce(new Error('Network interrupted'))
    .mockResolvedValue({ id: 'saved-run', status: 'COMPLETED' });
  renderStage();
  await waitFor(() => expect(aiQaService.processRun).toHaveBeenCalledTimes(1));
  fireEvent.click(await screen.findByRole('button', { name: 'Resume QA' }));
  await waitFor(() => expect(aiQaService.processRun).toHaveBeenCalledTimes(2));
  expect(aiQaService.processRun.mock.calls.every(([id]) => id === 'saved-run')).toBe(true);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Resume QA' })).not.toBeInTheDocument());
  expect(aiQaService.createRun).not.toHaveBeenCalled();
});

it('offers a single send menu and keeps filter-based sending behind its counted preview', async () => {
  aiQaService.preview.mockResolvedValue({ preview_id: 'p1', count: 2, matched: 3 });
  aiQaService.send.mockResolvedValue({ queued: 2, summary: { sent: [1, 2] } });
  renderStage();
  await screen.findByRole('heading', { name: 'Warehouse 1' });
  expect(screen.queryAllByRole('button', { name: /Refresh|Run QA|Bulk send/ })).toHaveLength(0);
  const menu = await openSendMenu();
  expect(menu.getByRole('menuitem', { name: 'Enter IDs or upload a file' })).toBeInTheDocument();
  fireEvent.click(menu.getByRole('menuitem', { name: 'Select by filters' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Bulk send to AI review' }));
  expect(aiQaService.createRun).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Preview count' }));
  const confirm = await dialog.findByRole('button', { name: 'Send 2 warehouses' });
  expect(aiQaService.send).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await waitFor(() => expect(aiQaService.send).toHaveBeenCalledWith('p1', 2));
  await waitFor(() => expect(aiQaService.list).toHaveBeenCalledTimes(2));
});

it('keeps the ID action disabled during processing while bulk selection remains available', async () => {
  aiQaService.runs.mockResolvedValue([{ id: 'inbox' }, { id: 'active', status: 'RUNNING' }]);
  aiQaService.processRun.mockResolvedValue({ id: 'active', status: 'RUNNING' });
  renderStage();
  await screen.findByText('Running warehouse QA…');
  const menu = await openSendMenu();
  expect(menu.getByRole('menuitem', { name: 'Enter IDs or upload a file' })).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(menu.getByRole('menuitem', { name: 'Select by filters' }));
  expect(await screen.findByRole('dialog', { name: 'Bulk send to AI review' })).toBeInTheDocument();
});

it('an admin starts a manual batch and the page advances it through the authenticated API', async () => {
  aiQaService.createRun.mockResolvedValue({ id: 'new-run', status: 'QUEUED', queued: 2 });
  aiQaService.processRun.mockResolvedValue({ id: 'new-run', status: 'COMPLETED' });
  renderStage();
  await screen.findByRole('heading', { name: 'Warehouse 1' });
  const dialog = await openIdDialog();
  fireEvent.change(within(dialog).getByLabelText('Warehouse IDs'), { target: { value: '603, 1065' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Run QA' }));
  await waitFor(() => expect(aiQaService.createRun).toHaveBeenCalledWith([603, 1065]));
  await waitFor(() =>
    expect(aiQaService.processRun).toHaveBeenCalledWith('new-run', expect.any(AbortSignal))
  );
});

it('a duplicate WHID rejection keeps the entered IDs and shows the server explanation without starting work', async () => {
  const explanation = 'WH603 is already in the QA/review pipeline. No new batch was created.';
  aiQaService.createRun.mockRejectedValue(
    Object.assign(new Error(explanation), {
      status: 409,
      code: 'QA_WAREHOUSE_IN_PIPELINE'
    })
  );
  renderStage();
  await screen.findByRole('heading', { name: 'Warehouse 1' });
  const dialog = await openIdDialog();
  fireEvent.change(within(dialog).getByLabelText('Warehouse IDs'), { target: { value: '603, 1065' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Run QA' }));
  expect(await screen.findByText(explanation)).toBeInTheDocument();
  expect(within(dialog).getByLabelText('Warehouse IDs')).toHaveValue('603, 1065');
  expect(aiQaService.createRun).toHaveBeenCalledTimes(1);
  expect(aiQaService.processRun).not.toHaveBeenCalled();
});
it('a missing source leaves other cards usable and the missing warehouse readable without assignment', async () => {
  warehouseService.getByIds.mockResolvedValue([{ id: 2, city: 'Present' }]);
  renderStage();
  expect(await screen.findByRole('heading', { name: 'Warehouse 1' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Warehouse 2' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Review AI flags for WH1' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Warehouse 1: saved only');
  fireEvent.click(screen.getByRole('button', { name: 'Review AI flags for WH2' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Warehouse 2: source available');
});
it('a temporary source outage preserves saved cards and refresh restores their current context', async () => {
  warehouseService.getByIds
    .mockRejectedValueOnce(new Error('Source offline'))
    .mockResolvedValue([{ id: 1 }, { id: 2 }]);
  renderStage();
  await screen.findByRole('heading', { name: 'Warehouse 1' });
  fireEvent.click(screen.getByRole('button', { name: 'Retry source' }));
  await waitFor(() =>
    expect(screen.queryByText('Source unavailable · saved review only')).not.toBeInTheDocument()
  );
  expect(screen.getByRole('heading', { name: 'Warehouse 2' })).toBeInTheDocument();
});
it('an authorization failure does not retain source records on screen', async () => {
  warehouseService.getByIds.mockRejectedValue(Object.assign(new Error('Access removed'), { status: 403 }));
  renderStage();
  expect(await screen.findByRole('alert')).toHaveTextContent('Access removed');
  expect(screen.queryByRole('heading', { name: 'Warehouse 1' })).not.toBeInTheDocument();
});

it('groups the selected count and actions, and removes the group when selection is cleared', async () => {
  renderStage();
  const first = await screen.findByRole('checkbox', { name: 'Select WH1' });
  const second = screen.getByRole('checkbox', { name: 'Select WH2' });
  const selection = () => screen.queryByRole('group', { name: 'Selected reviews' });
  expect(selection()).toBeNull();
  fireEvent.click(first);
  expect(within(selection()).getByRole('status')).toHaveTextContent('1 selected');
  fireEvent.click(second);
  const actions = within(selection());
  expect(actions.getByRole('status')).toHaveTextContent('2 selected');
  expect(actions.getByRole('button', { name: 'Approve selected' })).toBeEnabled();
  expect(actions.getByRole('button', { name: 'Dismiss selected' })).toBeEnabled();
  fireEvent.click(actions.getByRole('button', { name: 'Clear selection' }));
  expect(first).not.toBeChecked();
  expect(second).not.toBeChecked();
  expect(selection()).toBeNull();
});

it('sorts the queue and clears card selection when sort changes', async () => {
  renderStage();
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Select WH1' }));
  expect(screen.getByRole('group', { name: 'Selected reviews' })).toHaveTextContent('1 selected');
  fireEvent.click(screen.getByRole('button', { name: 'Filters', exact: true }));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Sort reviews' }));
  fireEvent.click(await screen.findByText('Most flags'));
  await waitFor(() => expect(aiQaService.list).toHaveBeenLastCalledWith('inbox', expect.any(AbortSignal), expect.objectContaining({ sort: 'most_flags', page: 1 })));
  expect(screen.getByRole('checkbox', { name: 'Select WH1' })).not.toBeChecked();
});
