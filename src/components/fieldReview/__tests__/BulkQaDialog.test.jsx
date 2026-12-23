import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import BulkQaDialog from '../BulkQaDialog';
import BulkResolveDialog from '../BulkResolveDialog';
import { aiQaService } from '../../../services/aiQaService';
vi.mock('../../../services/aiQaService', () => ({ aiQaService: { options: vi.fn(), preview: vi.fn(), send: vi.fn(), resolve: vi.fn() } }));
beforeEach(() => {
  Object.values(aiQaService).forEach(fn => fn.mockReset());
  aiQaService.options.mockResolvedValue({ employees: [], cities: [], micromarkets: [] });
});
it('keeps employee search usable while loading and previews only the selected uploaders', async () => {
  const pending = Promise.withResolvers();
  aiQaService.options.mockReturnValueOnce(pending.promise);
  aiQaService.preview.mockResolvedValue({ preview_id: 'preview', count: 2, matched: 2 });
  render(<App><BulkQaDialog open onClose={() => {}} /></App>);
  const employee = screen.getByRole('combobox', { name: 'Entered by' });
  fireEvent.mouseDown(employee);
  expect(employee).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('Loading employees…')).toBeInTheDocument();
  expect(screen.queryByText('No data')).not.toBeInTheDocument();
  fireEvent.change(employee, { target: { value: 'arjun' } });
  pending.resolve({ employees: [
    { label: 'Arjun Rao (ar@example.com)', value: 'ar@example.com' },
    { label: 'Prem (prem@example.com)', value: 'prem@example.com' }
  ] });
  fireEvent.click(await screen.findByText('Arjun Rao (ar@example.com)'));
  fireEvent.click(screen.getByRole('button', { name: 'Preview count' }));
  expect(await screen.findByText('2 warehouses ready')).toBeInTheDocument();
  expect(aiQaService.preview).toHaveBeenCalledWith({ enteredBy: 'ar@example.com' });
  fireEvent.mouseDown(employee);
  fireEvent.click(await screen.findByText('Prem (prem@example.com)'));
  expect(screen.queryByRole('button', { name: 'Send 2 warehouses' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Preview count' }));
  await waitFor(() => expect(aiQaService.preview).toHaveBeenLastCalledWith({ enteredBy: 'ar@example.com,prem@example.com' }));
});
it('allows a failed employee lookup to be retried without losing the other filters', async () => {
  aiQaService.options.mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValueOnce({
    employees: [{ label: 'Prem', value: 'prem@example.com' }]
  });
  aiQaService.preview.mockResolvedValue({ preview_id: 'preview', count: 0, matched: 0 });
  render(<App><BulkQaDialog open onClose={() => {}} /></App>);
  fireEvent.change(screen.getByLabelText('Entered from'), { target: { value: '2026-12-01' } });
  expect(await screen.findByText(/Connection lost/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry filters' }));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Entered by' }));
  fireEvent.click(await screen.findByText('Prem'));
  expect(screen.queryByText(/Connection lost/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Preview count' }));
  expect(await screen.findByText('No warehouses match these filters')).toBeInTheDocument();
  expect(aiQaService.preview).toHaveBeenCalledWith({ enteredBy: 'prem@example.com', enteredFrom: '2026-12-01' });
  expect(screen.queryByRole('button', { name: /^Send / })).not.toBeInTheDocument();
  expect(screen.queryByText(/0 of 0|0 ready/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(screen.getByLabelText('Entered from')).toHaveValue('');
  expect(screen.queryByText('No warehouses match these filters')).not.toBeInTheDocument();
  expect(aiQaService.preview).toHaveBeenCalledTimes(1);
  expect(aiQaService.send).not.toHaveBeenCalled();
});
it('explains skipped matches without offering a zero-count send', async () => {
  aiQaService.preview.mockResolvedValue({ preview_id: 'none', count: 0, matched: 2, summary: { sent: [], already_reviewed: [8], broker: [9] } });
  render(<App><BulkQaDialog open onClose={() => {}} /></App>);
  fireEvent.click(screen.getByRole('button', { name: 'Preview count' }));
  expect(await screen.findByText('No eligible warehouses')).toBeInTheDocument();
  expect(screen.getByText('Already reviewed (1)')).toBeInTheDocument();
  expect(screen.getByText('Broker listing (1)')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Send / })).not.toBeInTheDocument();
  expect(aiQaService.send).not.toHaveBeenCalled();
});
it('blocks an inverted date range and requires a new preview after an expired selection', async () => {
  aiQaService.preview.mockResolvedValue({ preview_id: 'old', count: 1, matched: 1, summary: { sent: [8] } });
  aiQaService.send.mockRejectedValue(Object.assign(new Error('Preview expired.'), { code: 'QA_PREVIEW_EXPIRED' }));
  render(<App><BulkQaDialog open onClose={() => {}} /></App>);
  fireEvent.change(screen.getByLabelText('Entered from'), { target: { value: '2026-12-09' } });
  fireEvent.change(screen.getByLabelText('Entered to'), { target: { value: '2026-12-08' } });
  expect(screen.getByRole('button', { name: 'Preview count' })).toBeDisabled();
  expect(screen.getByText('End date must be on or after the start date.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Entered to'), { target: { value: '2026-12-09' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview count' }));
  expect(await screen.findByText('1 warehouse ready')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Send 1 warehouse' }));
  expect(await screen.findByText('Preview expired.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Send / })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Preview count' })).toBeEnabled();
});
it('requires a counted preview before sending and invalidates it when the dates change', async () => {
  aiQaService.preview.mockResolvedValue({ preview_id: 'preview', count: 84, matched: 90, summary: { sent: [1], already_in_review: [2] } });
  aiQaService.send.mockResolvedValue({ queued: 84, summary: { sent: [1], already_in_review: [2] } });
  const onSent = vi.fn();
  render(<App><BulkQaDialog open onClose={() => {}} onSent={onSent} /></App>);
  expect(screen.queryByRole('button', { name: 'Send 84 warehouses' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Entered from'), { target: { value: '2026-12-01' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview count' }));
  expect(await screen.findByText('84 of 90 warehouses ready')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Entered to'), { target: { value: '2026-12-09' } });
  expect(screen.queryByRole('button', { name: 'Send 84 warehouses' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Preview count' }));
  expect(await screen.findByText('84 of 90 warehouses ready')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Send 84 warehouses' }));
  await waitFor(() => expect(aiQaService.send).toHaveBeenCalledWith('preview', 84));
  expect(onSent).toHaveBeenCalledTimes(1);
  expect(aiQaService.preview).toHaveBeenLastCalledWith(expect.objectContaining({ enteredFrom: '2026-12-01', enteredTo: '2026-12-09' }));
});
it('previews only the visible bulk selection and describes it before anything is sent', async () => {
  aiQaService.preview.mockResolvedValue({ preview_id: 'preview', count: 1, matched: 2, summary: { sent: [1], not_peb: [2] } });
  render(<App><BulkQaDialog open onClose={() => {}} initialFilters={{ search: 'hidden', minArea: 50000, reviewedStatus: 'reviewed', city: 'Bhiwandi' }} /></App>);
  fireEvent.click(screen.getByRole('button', { name: 'Preview count' }));
  expect(await screen.findByText('1 of 2 warehouses ready')).toBeInTheDocument();
  expect(screen.getByText('Outside QA scope (1)')).toBeInTheDocument();
  expect(aiQaService.preview).toHaveBeenCalledWith({ city: 'Bhiwandi' });
  expect(aiQaService.send).not.toHaveBeenCalled();
});
it('does not approve a new version loaded behind an open confirmation', async () => {
  aiQaService.resolve.mockResolvedValue({ succeeded: [1], failed: [] });
  const dialog = version => <App><BulkResolveDialog action="approve" rows={[{ warehouse_id: 1, run_id: 'run', version }]} onSaved={vi.fn()} onClose={vi.fn()} /></App>;
  const { rerender } = render(dialog(2));
  fireEvent.change(screen.getByLabelText('Bulk review comment'), { target: { value: 'Looks good.' } });
  rerender(dialog(3));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm approval' }));
  await waitFor(() => expect(aiQaService.resolve).toHaveBeenCalledWith(expect.objectContaining({
    items: [{ warehouse_id: 1, run_id: 'run', expected_version: 2 }],
  })));
});
it('keeps bulk conflicts visible, requires a reason and submits the selected versions', async () => {
  aiQaService.resolve.mockResolvedValue({ succeeded: [1], failed: [{ warehouse_id: 2, message: 'Review changed.' }] });
  const onSaved = vi.fn(), onClose = vi.fn();
  const rows = [1, 2].map(id => ({ warehouse_id: id, run_id: 'run', version: id }));
  render(<App><BulkResolveDialog action="dismiss" rows={rows} onSaved={onSaved} onClose={onClose} /></App>);
  expect(screen.getByRole('button', { name: 'Confirm dismissal' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Bulk review comment'), { target: { value: 'Checked the source.' } });
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Bulk dismissal reason' }));
  fireEvent.click(await screen.findByText('Not actionable'));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm dismissal' }));
  expect(await screen.findByText('1 completed. WH2: Review changed.')).toBeInTheDocument();
  expect(aiQaService.resolve).toHaveBeenCalledWith({ action: 'dismiss', reason: 'NOT_ACTIONABLE', note: 'Checked the source.', items: rows.map(row => ({ run_id: 'run', warehouse_id: row.warehouse_id, expected_version: row.version })) });
  expect(onSaved).toHaveBeenCalledTimes(1); expect(onClose).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Confirm dismissal' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(onClose).toHaveBeenCalledTimes(1); expect(aiQaService.resolve).toHaveBeenCalledTimes(1);
});
