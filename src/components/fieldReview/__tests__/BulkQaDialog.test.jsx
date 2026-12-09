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
it('requires a counted preview before sending and invalidates it when the dates change', async () => {
  aiQaService.preview.mockResolvedValue({ preview_id: 'preview', count: 84, matched: 90, summary: { sent: [1], already_in_review: [2] } });
  aiQaService.send.mockResolvedValue({ queued: 84, summary: { sent: [1], already_in_review: [2] } });
  const onSent = vi.fn();
  render(<App><BulkQaDialog open onClose={() => {}} onSent={onSent} /></App>);
  expect(screen.queryByRole('button', { name: 'Send 84 warehouses' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Entered from'), { target: { value: '2026-12-01' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview count' }));
  expect(await screen.findByText('Send 84 of 90 matching warehouses to AI review?')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Entered to'), { target: { value: '2026-12-09' } });
  expect(screen.queryByRole('button', { name: 'Send 84 warehouses' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Preview count' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Send 84 warehouses' }));
  await waitFor(() => expect(aiQaService.send).toHaveBeenCalledWith('preview', 84));
  expect(onSent).toHaveBeenCalledTimes(1);
  expect(aiQaService.preview).toHaveBeenLastCalledWith(expect.objectContaining({ enteredFrom: '2026-12-01', enteredTo: '2026-12-09' }));
});
it('previews only the visible bulk selection and describes it before anything is sent', async () => {
  aiQaService.preview.mockResolvedValue({ preview_id: 'preview', count: 1, matched: 2, summary: { sent: [1], not_peb: [2] } });
  render(<App><BulkQaDialog open onClose={() => {}} initialFilters={{ search: 'hidden', minArea: 50000, reviewedStatus: 'reviewed', city: 'Bhiwandi' }} /></App>);
  fireEvent.click(screen.getByRole('button', { name: 'Preview count' }));
  expect(await screen.findByText('1 ready to send · 1 will be skipped')).toBeInTheDocument();
  expect(aiQaService.preview).toHaveBeenCalledWith({ city: 'Bhiwandi' });
  expect(aiQaService.send).not.toHaveBeenCalled();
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
});
