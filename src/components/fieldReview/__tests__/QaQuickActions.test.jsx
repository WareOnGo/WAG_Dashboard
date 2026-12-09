import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import AuthContext from '../../../contexts/AuthContext';
import SendQaDialog from '../SendQaDialog';
import { AiReviewProvider } from '../AiReviewProvider';
import AiReviewControls from '../AiReviewControls';
import { aiQaService } from '../../../services/aiQaService';
vi.mock('../../../services/aiQaService', () => ({ aiQaService: {
  createRun: vi.fn(), summaries: vi.fn(), stamp: vi.fn(), config: vi.fn(), processRun: vi.fn(), importIds: vi.fn()
} }));
vi.mock('../AiQaReviewDialog', () => ({ default: ({ whid }) => <div role="dialog">AI review for {whid}</div> }));
const admin = { id: 1, email: 'admin@example.com', isAdmin: true };
const warehouse = { id: 1, warehouseType: 'PEB' };
const wrap = (child, user = admin) => <AuthContext.Provider value={{ user }}><App>{child}</App></AuthContext.Provider>;
beforeEach(() => {
  Object.values(aiQaService).forEach(fn => fn.mockReset());
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, revision: 'a'.repeat(32), reviewed: null }]);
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
  fireEvent.click(screen.getByText('Not PEB (1)'));
  expect(screen.getByText('WH2')).toBeInTheDocument();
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
it('opens the existing AI dialog from a dashboard label and stamps the displayed revision', async () => {
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, revision: 'a'.repeat(32), review: { run_id: 'run', stage: 'AI_REVIEW', flag_count: 2 } }]);
  aiQaService.stamp.mockResolvedValue({ by: 'Admin', at: new Date().toISOString() });
  render(wrap(<AiReviewProvider warehouses={[warehouse]}><AiReviewControls warehouse={warehouse} /></AiReviewProvider>));
  fireEvent.click(await screen.findByRole('button', { name: 'Pending review · 2 flags' }));
  expect(await screen.findByRole('dialog')).toHaveTextContent('AI review for 1');
  fireEvent.click(screen.getByRole('button', { name: 'Reviewed', exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: 'Mark Reviewed', exact: true }));
  await waitFor(() => expect(aiQaService.stamp).toHaveBeenCalledWith(1, 'a'.repeat(32)));
});
it('does not expose AI controls to employees and shows only their adjudicated outcome', async () => {
  const employee = { id: 2, email: 'prem@example.com', isAdmin: false };
  aiQaService.summaries.mockResolvedValue([{ warehouse_id: 1, review: { stage: 'DISMISSED', approved: 0, rejected: 2, flag_count: 2 } }]);
  render(wrap(<AiReviewProvider warehouses={[warehouse]}><AiReviewControls warehouse={warehouse} /></AiReviewProvider>, employee));
  expect(await screen.findByText('AI review: Dismissed')).toBeInTheDocument();
  expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Reviewed' })).not.toBeInTheDocument();
});
it('refreshes a Reviewed badge after an edited warehouse replaces the same ID', async () => {
  aiQaService.summaries.mockResolvedValueOnce([{ warehouse_id: 1, revision: 'a'.repeat(32), reviewed: { by: 'Admin', at: '2026-12-09T10:00:00Z' } }]);
  const tree = value => wrap(<AiReviewProvider warehouses={[value]}><AiReviewControls warehouse={value} /></AiReviewProvider>);
  const view = render(tree(warehouse));
  expect(await screen.findByText(/Reviewed · Admin/)).toBeInTheDocument();
  view.rerender(tree({ ...warehouse, city: 'Mumbai' }));
  await waitFor(() => expect(screen.queryByText(/Reviewed · Admin/)).not.toBeInTheDocument());
  expect(await screen.findByRole('button', { name: 'Reviewed', exact: true })).toBeEnabled();
});
it('keeps the single-send summary visible while refreshed dashboard cards are replaced', async () => {
  aiQaService.createRun.mockResolvedValue({ summary: { sent: [1], not_found: [] } });
  const warehouses = [warehouse];
  const tree = show => wrap(<AiReviewProvider warehouses={warehouses}>{show && <AiReviewControls warehouse={warehouse} />}</AiReviewProvider>);
  const view = render(tree(true));
  await waitFor(() => expect(screen.getByRole('switch', { name: 'AI review WH1' })).toBeEnabled());
  fireEvent.click(screen.getByRole('switch', { name: 'AI review WH1' }));
  expect(await screen.findByText('1 sent · 0 not sent')).toBeInTheDocument();
  view.rerender(tree(false));
  expect(screen.getByRole('dialog', { name: 'AI review send · WH1' })).toHaveTextContent('1 sent · 0 not sent');
});
