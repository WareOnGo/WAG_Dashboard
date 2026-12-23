import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from 'antd';
import AuthContext from '../../../contexts/AuthContext';
import SendQaDialog from '../SendQaDialog';
import { AiReviewProvider } from '../AiReviewProvider';
import AiReviewControls from '../AiReviewControls';
import ReviewedChip from '../ReviewedChip';
import SimpleWarehouseCard from '../../SimpleWarehouseCard';
import { aiQaService } from '../../../services/aiQaService';
vi.mock('../../../services/aiQaService', () => ({ aiQaService: {
  createRun: vi.fn(), summaries: vi.fn(), stamp: vi.fn(), clearStamp: vi.fn(), config: vi.fn(), processRun: vi.fn(), importIds: vi.fn()
} }));
vi.mock('../AiQaReviewDialog', () => ({ default: ({ whid }) => <div role="dialog">AI review for {whid}</div> }));
const admin = { id: 1, email: 'admin@example.com', isAdmin: true };
const warehouse = { id: 1, warehouseType: 'PEB', review_revision: 'b'.repeat(32) };
const wrap = (child, user = admin) => <AuthContext.Provider value={{ user }}><App>{child}</App></AuthContext.Provider>;
function Controls({ warehouse }) {
  return <><ReviewedChip warehouse={warehouse} /><AiReviewControls warehouse={warehouse} /></>;
}
async function reviewActions() {
  const button = screen.getByRole('button', { name: 'More review actions for WH1' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  return within(await screen.findByRole('menu'));
}
async function markReviewed() {
  const chip = screen.getByRole('switch', { name: 'Warehouse 1 reviewed status' });
  await waitFor(() => expect(chip).toBeEnabled());
  fireEvent.click(chip);
}
beforeEach(() => {
  Object.values(aiQaService).forEach(fn => fn.mockReset());
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, reviewed: null }]);
  aiQaService.config.mockResolvedValue({});
});
it('opens Run QA empty, previews the unique ID count and displays the skipped IDs', async () => {
  aiQaService.createRun.mockResolvedValue({ id: 'new', queued: 1, skipped: 1, summary: { sent: [1], not_peb: [2] } });
  render(wrap(<SendQaDialog open onClose={() => {}} onSent={() => {}} />));
  expect(screen.getByLabelText('Warehouse IDs')).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Run QA', exact: true })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Warehouse IDs'), { target: { value: '1, 2\n1' } });
  expect(screen.getByText('2 unique warehouse IDs found')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Run QA', exact: true }));
  await waitFor(() => expect(aiQaService.createRun).toHaveBeenCalledWith([1, 2]));
  expect(await screen.findByText('1 sent · 1 not sent')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Outside QA scope (1)'));
  expect(screen.getByText('WH2')).toBeInTheDocument();
});
it('blocks sending the previous IDs after an upload fails until they are checked again', async () => {
  aiQaService.importIds.mockRejectedValue(new Error('Invalid file.'));
  render(wrap(<SendQaDialog open onClose={() => {}} />));
  const ids = screen.getByLabelText('Warehouse IDs');
  fireEvent.change(ids, { target: { value: '101' } });
  const file = new File(['id\n1e2'], 'ids.csv', { type: 'text/csv' });
  fireEvent.change(screen.getByLabelText('Upload warehouse IDs'), { target: { files: [file] } });
  expect(await screen.findByText(/Invalid file/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Run QA' })).toBeDisabled();
  expect(aiQaService.createRun).not.toHaveBeenCalled();
  fireEvent.change(ids, { target: { value: '102' } });
  expect(screen.getByRole('button', { name: 'Run QA' })).toBeEnabled();
});
it('retries only the failed chunk and retains the original successful-send summary', async () => {
  const ids = Array.from({ length: 101 }, (_, index) => index + 1);
  aiQaService.createRun.mockResolvedValueOnce({ summary: { sent: ids.slice(0, 100) } })
    .mockRejectedValueOnce(new Error('Connection interrupted'))
    .mockResolvedValueOnce({ summary: { sent: [101] } });
  const onSent = vi.fn();
  render(wrap(<SendQaDialog open onClose={() => {}} onSent={onSent} />));
  fireEvent.change(screen.getByLabelText('Warehouse IDs'), { target: { value: ids.join(' ') } });
  fireEvent.click(screen.getByRole('button', { name: 'Run QA', exact: true }));
  expect(await screen.findByText('Connection interrupted')).toBeInTheDocument();
  expect(screen.getByText('100 sent · 0 not sent')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Run QA', exact: true }));
  expect(await screen.findByText('101 sent · 0 not sent')).toBeInTheDocument();
  expect(aiQaService.createRun).toHaveBeenCalledTimes(3);
  expect(aiQaService.createRun).toHaveBeenLastCalledWith([101]);
  expect(onSent).toHaveBeenCalledTimes(2);
});
it('opens findings without resubmitting and stamps the displayed revision from the header chip', async () => {
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, revision: 'a'.repeat(32), review: { run_id: 'run', stage: 'AI_REVIEW', flag_count: 2 } }]);
  aiQaService.stamp.mockResolvedValue({ by: 'Admin', at: new Date().toISOString() });
  render(wrap(<AiReviewProvider warehouses={[warehouse]}><Controls warehouse={warehouse} /></AiReviewProvider>));
  fireEvent.click(await screen.findByRole('button', { name: 'Review findings' }));
  expect(await screen.findByRole('dialog')).toHaveTextContent('AI review for 1');
  expect(aiQaService.createRun).not.toHaveBeenCalled();
  await markReviewed();
  fireEvent.click(await screen.findByRole('button', { name: 'Mark as reviewed', exact: true }));
  // The status request may run after a concurrent warehouse edit. Only the
  // revision attached to the details actually displayed can be confirmed.
  await waitFor(() => expect(aiQaService.stamp).toHaveBeenCalledWith(1, 'b'.repeat(32)));
});
it('does not fetch or expose review status or controls to ordinary employees', async () => {
  const employee = { id: 2, email: 'prem@example.com', isAdmin: false };
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, review: { stage: 'DISMISSED', approved: 0, rejected: 2, flag_count: 2 } }]);
  render(wrap(<AiReviewProvider warehouses={[warehouse]}><Controls warehouse={warehouse} /></AiReviewProvider>, employee));
  expect(screen.queryByText('AI review: Dismissed')).not.toBeInTheDocument();
  expect(aiQaService.summaries).not.toHaveBeenCalled();
  expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
it('keeps the confirmed revision fixed if the warehouse refreshes while the confirmation is open', async () => {
  aiQaService.stamp.mockResolvedValue({ by: 'Admin', at: new Date().toISOString() });
  const tree = value => wrap(<AiReviewProvider warehouses={[value]}><Controls warehouse={value} /></AiReviewProvider>);
  const view = render(tree(warehouse));
  await markReviewed();
  view.rerender(tree({ ...warehouse, city: 'Pune', review_revision: 'c'.repeat(32) }));
  fireEvent.click(await screen.findByRole('button', { name: 'Mark as reviewed', exact: true }));
  await waitFor(() => expect(aiQaService.stamp).toHaveBeenCalledWith(1, warehouse.review_revision));
});
it('requires a revision from the displayed warehouse even when a newer status revision exists', async () => {
  const oldResponse = { id: 1, warehouseType: 'PEB' };
  render(wrap(<AiReviewProvider warehouses={[oldResponse]}><Controls warehouse={oldResponse} /></AiReviewProvider>));
  await waitFor(() => expect(aiQaService.summaries).toHaveBeenCalled());
  expect(screen.getByRole('switch', { name: 'Warehouse 1 reviewed status' })).toBeDisabled();
});
it('refreshes a Reviewed badge after an edited warehouse replaces the same ID', async () => {
  aiQaService.summaries.mockResolvedValueOnce([{ warehouse_id: 1, revision: 'a'.repeat(32), reviewed: { by: 'Admin', at: '2026-12-09T10:00:00Z' } }]);
  const tree = value => wrap(<AiReviewProvider warehouses={[value]}><Controls warehouse={value} /></AiReviewProvider>);
  const view = render(tree(warehouse));
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Warehouse 1 reviewed status' })).toBeChecked());
  view.rerender(tree({ ...warehouse, city: 'Mumbai', review_revision: 'c'.repeat(32) }));
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Warehouse 1 reviewed status' })).not.toBeChecked());
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Warehouse 1 reviewed status' })).toBeEnabled());
});
it('does not refetch status when a parent recreates the same warehouse array', async () => {
  const tree = () => wrap(<AiReviewProvider warehouses={[{ ...warehouse }]}><Controls warehouse={warehouse} /></AiReviewProvider>);
  const view = render(tree());
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send to AI review' })).toBeEnabled());
  expect(aiQaService.summaries).toHaveBeenCalledTimes(1);
  view.rerender(tree());
  expect(aiQaService.summaries).toHaveBeenCalledTimes(1);
});
it('keeps the single-send summary visible while refreshed dashboard cards are replaced', async () => {
  aiQaService.createRun.mockResolvedValue({ summary: { sent: [1], not_found: [] } });
  const warehouses = [warehouse];
  const tree = show => wrap(<AiReviewProvider warehouses={warehouses}>{show && <Controls warehouse={warehouse} />}</AiReviewProvider>);
  const view = render(tree(true));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send to AI review' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Send to AI review' }));
  expect(await screen.findByText('1 sent · 0 not sent')).toBeInTheDocument();
  view.rerender(tree(false));
  expect(screen.getByRole('dialog', { name: 'AI review send · WH1' })).toHaveTextContent('1 sent · 0 not sent');
});

it('submits once, disables repeat clicks while sending, then shows a queued status instead of a toggle', async () => {
  let finishSend;
  aiQaService.createRun.mockReturnValue(new Promise(resolve => { finishSend = resolve; }));
  aiQaService.processRun.mockResolvedValue({ status: 'RUNNING' });
  render(wrap(<AiReviewProvider warehouses={[warehouse]}><Controls warehouse={warehouse} /></AiReviewProvider>));
  const send = screen.getByRole('button', { name: 'Send to AI review' });
  expect(send).toBeDisabled();
  await waitFor(() => expect(send).toBeEnabled());
  fireEvent.click(send);
  fireEvent.click(send);
  expect(aiQaService.createRun).toHaveBeenCalledTimes(1);
  expect(aiQaService.createRun).toHaveBeenCalledWith([1]);
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, pending: true, run_id: 'queued' }]);
  finishSend({ summary: { sent: [1] } });
  expect(await screen.findByText('AI review queued')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Send to AI review' })).not.toBeInTheDocument();
  expect(screen.queryByRole('switch', { name: /AI review/ })).not.toBeInTheDocument();
});

it.each([
  ['SKIPPED_BROKER', 'Broker listing'],
  ['SKIPPED_WAREHOUSE_TYPE', 'Outside QA scope'],
  ['SKIPPED_UNKNOWN', 'Ineligible'],
])('includes the %s reason inside the disabled send button and keeps manual review available', async (exclusion, explanation) => {
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, exclusion }]);
  render(wrap(<AiReviewProvider warehouses={[warehouse]}><Controls warehouse={warehouse} /></AiReviewProvider>));
  const send = screen.getByRole('button', { name: 'Send to AI review' });
  expect(await within(send).findByText(explanation)).toBeInTheDocument();
  expect(send).toHaveAccessibleDescription(explanation);
  expect(screen.queryByText(/outside AI review for now/)).not.toBeInTheDocument();
  expect(send).toBeDisabled();
  fireEvent.click(send);
  expect(aiQaService.createRun).not.toHaveBeenCalled();
  await markReviewed();
  expect(await screen.findByRole('dialog', { name: 'Mark WH1 as reviewed?' })).toBeInTheDocument();
  expect(aiQaService.stamp).not.toHaveBeenCalled();
});

it.each(['AI_REVIEW', 'APPROVED', 'ASSIGNED'])('opens %s results without offering a duplicate run', async stage => {
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, review: { run_id: 'run', stage, flag_count: 1 } }]);
  render(wrap(<AiReviewProvider warehouses={[warehouse]}><Controls warehouse={warehouse} /></AiReviewProvider>));
  expect(await screen.findByText('1 flag')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: stage === 'AI_REVIEW' ? 'Review findings' : 'View AI review' }));
  expect(await screen.findByRole('dialog')).toHaveTextContent('AI review for 1');
  expect(screen.queryByRole('button', { name: 'More review actions for WH1' })).not.toBeInTheDocument();
  expect(aiQaService.createRun).not.toHaveBeenCalled();
});

it('keeps historical results available and makes rerunning an explicit secondary action', async () => {
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, review: { run_id: 'old', stage: 'STALE', flag_count: 2 } }]);
  aiQaService.createRun.mockResolvedValue({ summary: { sent: [1] } });
  render(wrap(<AiReviewProvider warehouses={[warehouse]}><Controls warehouse={warehouse} /></AiReviewProvider>));
  expect(await screen.findByRole('button', { name: 'View AI review' })).toBeInTheDocument();
  const menu = await reviewActions();
  fireEvent.click(menu.getByRole('menuitem', { name: 'Run AI review again' }));
  await waitFor(() => expect(aiQaService.createRun).toHaveBeenCalledWith([1]));
});

it('labels older results as previous while a fresh evaluation is queued', async () => {
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, pending: true, run_id: 'new', review: { run_id: 'old', stage: 'STALE', flag_count: 2 } }]);
  aiQaService.processRun.mockResolvedValue({ status: 'RUNNING' });
  render(wrap(<AiReviewProvider warehouses={[warehouse]}><Controls warehouse={warehouse} /></AiReviewProvider>));
  expect(await screen.findByText('AI review queued')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Review findings|View AI review|Send to AI review/ })).not.toBeInTheDocument();
  const menu = await reviewActions();
  expect(menu.queryByRole('menuitem', { name: 'Run AI review again' })).not.toBeInTheDocument();
  fireEvent.click(menu.getByRole('menuitem', { name: 'View previous AI review' }));
  expect(await screen.findByRole('dialog')).toHaveTextContent('AI review for 1');
  expect(aiQaService.createRun).not.toHaveBeenCalled();
});

it('shows the reviewer/date and clears only after confirmation', async () => {
  const reviewed = { by: 'Meera', at: '2026-12-16T10:00:00Z', version: 'a'.repeat(32) };
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, reviewed }]);
  aiQaService.clearStamp.mockResolvedValue({ reviewed: null });
  render(wrap(<AiReviewProvider warehouses={[warehouse]}><Controls warehouse={warehouse} /></AiReviewProvider>));
  const chip = screen.getByRole('switch', { name: 'Warehouse 1 reviewed status' });
  await waitFor(() => expect(chip).toBeChecked());
  expect(chip).toHaveAttribute('title', expect.stringContaining('Meera'));
  expect(chip).toHaveAttribute('title', expect.stringContaining('16/12/2026'));
  fireEvent.click(chip);
  expect(await screen.findByRole('dialog', { name: 'Mark WH1 not reviewed?' })).toBeInTheDocument();
  expect(aiQaService.clearStamp).not.toHaveBeenCalled();
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, reviewed: null }]);
  fireEvent.click(screen.getByRole('button', { name: 'Mark not reviewed', exact: true }));
  await waitFor(() => expect(aiQaService.clearStamp).toHaveBeenCalledWith(1, reviewed.version));
  await waitFor(() => expect(chip).toBeEnabled());
  expect(chip).not.toBeChecked();
  expect(chip).toHaveTextContent('Not reviewed');
  expect(aiQaService.stamp).not.toHaveBeenCalled();
});

it('does not change the status when the confirmation is cancelled', async () => {
  render(wrap(<AiReviewProvider warehouses={[warehouse]}><Controls warehouse={warehouse} /></AiReviewProvider>));
  await markReviewed();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByRole('switch', { name: 'Warehouse 1 reviewed status' })).not.toBeChecked();
  expect(aiQaService.stamp).not.toHaveBeenCalled();
  expect(aiQaService.clearStamp).not.toHaveBeenCalled();
});

it('retains the confirmed stamp version if a newer status arrives before clearing', async () => {
  const reviewed = { by: 'Meera', at: '2026-12-16T10:00:00Z', version: 'a'.repeat(32) };
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, reviewed }]);
  aiQaService.clearStamp.mockRejectedValue(new Error('Review status changed. Refresh before marking Not reviewed.'));
  render(wrap(<AiReviewProvider warehouses={[warehouse]}><Controls warehouse={warehouse} /></AiReviewProvider>));
  await markReviewed();
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, reviewed: { ...reviewed, version: 'c'.repeat(32), by: 'Another admin' } }]);
  fireEvent(window, new Event('warehouse-field-review-updated'));
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Warehouse 1 reviewed status' })).toHaveAttribute('title', expect.stringContaining('Another admin')));
  fireEvent.click(screen.getByRole('button', { name: 'Mark not reviewed', exact: true }));
  expect(await screen.findByText('Review status changed. Refresh before marking Not reviewed.')).toBeInTheDocument();
  expect(aiQaService.clearStamp).toHaveBeenCalledWith(1, reviewed.version);
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Warehouse 1 reviewed status' })).toBeChecked());
});

it('places the Reviewed toggle alongside Hidden and exposes no duplicate manual action in the footer', async () => {
  render(wrap(<AiReviewProvider warehouses={[warehouse]}><SimpleWarehouseCard warehouse={{ ...warehouse, visibility: false }} /></AiReviewProvider>));
  const statuses = screen.getByText('hidden').closest('.simple-warehouse-card__statuses');
  const chip = within(statuses).getByRole('switch', { name: 'Warehouse 1 reviewed status' });
  await waitFor(() => expect(chip).toBeEnabled());
  expect(chip).toHaveTextContent('Not reviewed');
  expect(screen.queryByRole('button', { name: 'More review actions for WH1' })).not.toBeInTheDocument();
});

it('keeps reviewed status read-only for reviewers and disables clearing an older server response without a version', async () => {
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, reviewed: { by: 'Meera', at: '2026-12-16T10:00:00Z' } }]);
  const employee = { id: 2, email: 'prem@example.com', isAdmin: false, isReviewer: true };
  const view = render(wrap(<AiReviewProvider warehouses={[warehouse]}><Controls warehouse={warehouse} /></AiReviewProvider>, employee));
  expect(await screen.findByText('Reviewed', { exact: true })).toBeInTheDocument();
  expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  view.rerender(wrap(<AiReviewProvider warehouses={[warehouse]}><Controls warehouse={warehouse} /></AiReviewProvider>));
  const chip = screen.getByRole('switch', { name: 'Warehouse 1 reviewed status' });
  await waitFor(() => expect(chip).toBeChecked());
  expect(chip).toBeDisabled();
  fireEvent.click(chip);
  expect(aiQaService.clearStamp).not.toHaveBeenCalled();
});

it('allows retry after a send error without opening the warehouse card', async () => {
  aiQaService.createRun.mockRejectedValueOnce(new Error('Connection interrupted'))
    .mockResolvedValueOnce({ summary: { sent: [1] } });
  const openWarehouse = vi.fn();
  render(wrap(<AiReviewProvider warehouses={[warehouse]}><div onClick={openWarehouse}><Controls warehouse={warehouse} /></div></AiReviewProvider>));
  const send = screen.getByRole('button', { name: 'Send to AI review' });
  await waitFor(() => expect(send).toBeEnabled());
  fireEvent.click(send);
  expect(await screen.findByText('Connection interrupted')).toBeInTheDocument();
  await waitFor(() => expect(send).toBeEnabled());
  fireEvent.click(send);
  expect(await screen.findByText('1 sent · 0 not sent')).toBeInTheDocument();
  expect(aiQaService.createRun).toHaveBeenCalledTimes(2);
  expect(openWarehouse).not.toHaveBeenCalled();
});

it('discards review badges and stops fetching status when reviewer access is revoked', async () => {
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, reviewed: { by: 'Meera', at: '2026-12-16T10:00:00Z' } }]);
  const reviewer = { id: 2, email: 'prem@example.com', isReviewer: true };
  const tree = user => wrap(<AiReviewProvider warehouses={[warehouse]}><Controls warehouse={warehouse} /></AiReviewProvider>, user);
  const view = render(tree(reviewer));
  expect(await screen.findByText('Reviewed', { exact: true })).toBeInTheDocument();
  view.rerender(tree({ ...reviewer, isReviewer: false }));
  expect(screen.queryByText('Reviewed', { exact: true })).not.toBeInTheDocument();
  expect(screen.queryByText('Not reviewed', { exact: true })).not.toBeInTheDocument();
  expect(aiQaService.summaries).toHaveBeenCalledTimes(1);
});
