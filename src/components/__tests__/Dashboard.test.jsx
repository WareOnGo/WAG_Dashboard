import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, fireEvent, act, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/testUtils';
import { mockWarehouses } from '../../test/mockData';
import Dashboard from '../Dashboard';
import AuthContext from '../../contexts/AuthContext';
import { warehouseService } from '../../services/warehouseService';
import { fieldReviewService } from '../../services/fieldReviewService';
import { aiQaService } from '../../services/aiQaService';

vi.mock('../../services/aiQaService', () => ({ aiQaService: {
  summaries: vi.fn(), options: vi.fn(), stageCounts: vi.fn(),
} }));

vi.mock('../../services/fieldReviewService', () => ({
  fieldReviewService: { summaries: vi.fn(), setup: vi.fn() },
}));

vi.mock('../../services/warehouseService', () => ({
  warehouseService: {
    list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(),
    getCoordinates: vi.fn(), getContactNumber: vi.fn(), getById: vi.fn(), getFilterOptions: vi.fn(),
  },
}));
vi.mock('../../services/imageLabelService', () => ({
  imageLabelService: { invalidate: vi.fn(), getCached: vi.fn(), getForWarehouse: vi.fn() },
}));
vi.mock('../../utils/errorHandler', async importOriginal => {
  const real = await importOriginal();
  return {
    ...real, clearErrors: vi.fn(), showSuccessMessage: vi.fn(),
    withRetry: (fn, options) => options.operationType === 'create' ? real.withRetry(fn, options) : fn(),
  };
});
// Form behavior has its own real-component suite. Here the form is the boundary
// for testing the dashboard's confirmation, persistence, and refresh behavior.
vi.mock('../WarehouseForm', () => ({ default: ({ visible, initialData, onSubmit, onCancel, availabilityOnly }) => visible && (
  <div role="dialog" aria-label="Warehouse editor" data-availability-only={String(!!availabilityOnly)}>
    <span>{initialData ? `Editing ${initialData.id}` : 'New warehouse'}</span>
    <span data-testid="editor-contact">{initialData?.contactNumber}</span>
    <button onClick={() => onSubmit({ warehouseType: 'PEB', city: 'Bangalore', contactNumber: '9876543210' }).catch(() => {})}>Submit warehouse</button>
    <button onClick={onCancel}>Cancel editor</button>
  </div>
) }));
vi.mock('../MapView', () => ({ default: ({ filters, refreshKey, active }) => <div data-testid="map" data-refresh={refreshKey} data-active={String(active)}>{JSON.stringify(filters)}</div> }));
vi.mock('../VisitNotes', () => ({ default: () => null }));

const auth = { isAuthenticated: true, isLoading: false, user: { name: 'Tester', isAdmin: true, capabilities: { DASHBOARD: true } } };
const page = (data = mockWarehouses, total = data.length) => ({ data, pagination: { total } });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const open = (session = auth) => renderWithProviders(<Dashboard />, { auth: session });
const loaded = () => screen.findByText('#1');
const search = () => screen.getByRole('textbox', { name: 'Search warehouses' });
const cardFor = id => screen.getByText(`#${id}`).closest('.simple-warehouse-card');
const settleDebounce = () => act(() => new Promise(resolve => setTimeout(resolve, 350)));

beforeEach(() => {
  vi.clearAllMocks();
  Object.values(warehouseService).forEach(mock => mock.mockReset());
  localStorage.clear();
  localStorage.setItem('warehouse-view-preference', 'table');
  warehouseService.list.mockResolvedValue(page());
  warehouseService.getCoordinates.mockResolvedValue([]);
  warehouseService.getContactNumber.mockResolvedValue({ contactNumber: '9876543210' });
  warehouseService.getById.mockResolvedValue({ WarehouseProximity: [] });
  warehouseService.getFilterOptions.mockResolvedValue({ locations: [], warehouseTypes: [] });
  fieldReviewService.summaries.mockReset().mockResolvedValue([]);
  aiQaService.summaries.mockReset().mockImplementation(async ids => ids.map(warehouse_id => ({ warehouse_id, reviewed: null })));
  aiQaService.options.mockReset().mockResolvedValue({ employees: [], senders: [] });
  aiQaService.stageCounts.mockReset().mockResolvedValue({});
});

it.each([
  { isAdmin: true }, { isReviewer: true },
])('keeps review filters inside Filters for authorized users: %j', async role => {
  warehouseService.list.mockResolvedValue(page([mockWarehouses[0]]));
  open({ ...auth, user: { ...role, email: 'reviewer@example.com', capabilities: { DASHBOARD: true, WAREHOUSE_VIEW_OWN: true, WAREHOUSE_VIEW_ALL: true } } });
  await loaded();
  expect(screen.queryByLabelText('Entered by')).not.toBeInTheDocument();
  expect(aiQaService.options).not.toHaveBeenCalled();
  const toggle = screen.getByRole('button', { name: 'Filters' });
  fireEvent.click(toggle);
  const panel = screen.getByRole('region', { name: 'Warehouse filters' });
  expect(within(panel).getByLabelText('Entered by', { selector: 'input' })).toHaveRole('combobox');
  expect(within(panel).getByLabelText('Reviewed status', { selector: 'input' })).toHaveRole('combobox');
  await waitFor(() => expect(aiQaService.options).toHaveBeenCalledTimes(1));
  fireEvent.click(toggle);
  expect(screen.queryByLabelText('Entered by')).not.toBeInTheDocument();
});

it('hides review controls from ordinary dashboard users and makes no AI-summary request', async () => {
  open({ ...auth, user: { email: 'employee@example.com', capabilities: { DASHBOARD: true, WAREHOUSE_VIEW_OWN: true, WAREHOUSE_VIEW_ALL: true } } });
  await loaded();
  fireEvent.click(screen.getByRole('button', { name: 'Filters', exact: true }));
  expect(screen.queryByRole('combobox', { name: 'Entered by' })).not.toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: 'Review stage' })).not.toBeInTheDocument();
  expect(screen.queryByRole('switch', { name: /reviewed status/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Bulk send to AI review' })).not.toBeInTheDocument();
  expect(aiQaService.summaries).not.toHaveBeenCalled();
  expect(aiQaService.options).not.toHaveBeenCalled();
});

it('drops applied review filters before the first list and map reads after reviewer access is revoked', async () => {
  const user = { email: 'reviewer@example.com', capabilities: { DASHBOARD: true, WAREHOUSE_VIEW_OWN: true, WAREHOUSE_VIEW_ALL: true } };
  const tree = isReviewer => <AuthContext.Provider value={{ ...auth, user: { ...user, isReviewer } }}><Dashboard /></AuthContext.Provider>;
  const view = renderWithProviders(tree(true));
  await loaded();
  fireEvent.click(screen.getByRole('button', { name: 'Show map' }));
  fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Reviewed status' }));
  fireEvent.click(await screen.findByTitle('Reviewed'));
  await waitFor(() => expect(warehouseService.list).toHaveBeenLastCalledWith(expect.objectContaining({ reviewedStatus: 'reviewed' })));
  expect(screen.getByTestId('map')).toHaveTextContent('reviewedStatus');
  warehouseService.list.mockClear();
  view.rerender(tree(false));
  await waitFor(() => expect(warehouseService.list).toHaveBeenCalled());
  expect(warehouseService.list.mock.calls[0][0]).not.toHaveProperty('reviewedStatus');
  expect(screen.queryByText(/Reviewed status:/)).toBeNull();
  expect(screen.queryByRole('combobox', { name: 'Reviewed status' })).toBeNull();
  expect(await screen.findByTestId('map')).not.toHaveTextContent('reviewedStatus');
});

describe('Dashboard current list contract', () => {
  it('shows bundled flags and per-field notes without a summaries request, then refreshes them with the page', async () => {
    const row = { ...mockWarehouses[0], imageLabels: {}, fieldReviewSummary: { warehouseId: 1,
      activeCount: 1, activeFieldKeys: ['ratePerSqft'],
      activeFields: [{ fieldKey: 'ratePerSqft', comment: 'Confirm the quoted rent.' }],
      canOpen: false, reviewId: null } };
    warehouseService.list.mockResolvedValue(page([row]));
    open();
    await screen.findByText('Flagged for review · 1 field');
    fireEvent.click(within(cardFor(1)).getByRole('button', { name: /View$/ }));
    expect(screen.getByRole('note', { name: 'Rate per sq ft review note' })).toHaveTextContent('Confirm the quoted rent.');
    expect(fieldReviewService.summaries).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close', exact: true }));
    warehouseService.list.mockResolvedValue(page([{ ...row, fieldReviewSummary: {
      warehouseId: 1, activeCount: 0, activeFieldKeys: [], activeFields: [], canOpen: false, reviewId: null,
    } }]));
    act(() => window.dispatchEvent(new Event('warehouse-field-review-updated')));
    await waitFor(() => expect(screen.queryByText('Flagged for review · 1 field')).not.toBeInTheDocument());
    await loaded();
    fireEvent.click(within(cardFor(1)).getByRole('button', { name: /View$/ }));
    expect(screen.queryByRole('note', { name: 'Rate per sq ft review note' })).not.toBeInTheDocument();
    expect(fieldReviewService.summaries).not.toHaveBeenCalled();
  });

  it.each([null, 'table', 'cards'])('loads cards and the server total with saved preference %s', async preference => {
    if (preference) localStorage.setItem('warehouse-view-preference', preference);
    else localStorage.removeItem('warehouse-view-preference');
    warehouseService.list.mockResolvedValue(page(mockWarehouses, 42));
    open();
    await loaded();
    expect(screen.getByText('2 of 42 results')).toBeInTheDocument();
    expect(cardFor(1)).toBeInTheDocument();
    expect(cardFor(2)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Table|Cards|recommended/i })).not.toBeInTheDocument();
    expect(warehouseService.list).toHaveBeenCalledWith({ page: 1, limit: 20, includeImageLabels: 'true', includeFieldReviews: 'true' });
    await settleDebounce();
    expect(warehouseService.list).toHaveBeenCalledTimes(1);
  });

  it.each([
    { ...auth, isLoading: true },
    { ...auth, isAuthenticated: false, user: null },
    { ...auth, user: { capabilities: { DASHBOARD: false } } },
  ])('does not fetch before access is available: %j', async session => {
    open(session);
    await settleDebounce();
    expect(warehouseService.list).not.toHaveBeenCalled();
    expect(warehouseService.getCoordinates).not.toHaveBeenCalled();
  });

  it('starts loading once authentication finishes', async () => {
    const view = renderWithProviders(<AuthContext.Provider value={{ ...auth, isLoading: true }}><Dashboard /></AuthContext.Provider>);
    expect(warehouseService.list).not.toHaveBeenCalled();
    view.rerender(<AuthContext.Provider value={auth}><Dashboard /></AuthContext.Provider>);
    await loaded();
    expect(warehouseService.list).toHaveBeenCalledTimes(1);
  });

  it('shows empty results without reporting a network failure', async () => {
    warehouseService.list.mockResolvedValue(page([]));
    open();
    expect(await screen.findByText('0 of 0 results')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('retries a failed first load and restores the list', async () => {
    warehouseService.list.mockRejectedValueOnce(new Error('Network unavailable'));
    open();
    expect(await screen.findByText('Connection problem')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Retry').closest('button'));
    await loaded();
    expect(screen.queryByText('Connection problem')).not.toBeInTheDocument();
  });

  it.each(['Storage', '+91 (98765) 43210', '0091 98765-43210'])('searches on the server for %s and clears the search parameter', async term => {
    open();
    await loaded();
    warehouseService.list.mockResolvedValue(page([{ ...mockWarehouses[1], contactNumber: undefined }]));
    fireEvent.change(search(), { target: { value: term } });
    await waitFor(() => expect(warehouseService.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: term, page: 1 })));
    expect(await screen.findByText('1 of 1 results')).toBeInTheDocument();
    expect(screen.queryByText('#1')).not.toBeInTheDocument();
    warehouseService.list.mockResolvedValue(page());
    fireEvent.change(search(), { target: { value: '' } });
    await loaded();
    expect(warehouseService.list.mock.lastCall[0]).not.toHaveProperty('search');
  });

  it('changes server pages and returns to page one after a filter changes', async () => {
    warehouseService.list.mockResolvedValue(page(mockWarehouses, 42));
    open();
    await loaded();
    await settleDebounce();
    fireEvent.click(screen.getByTitle('2'));
    await waitFor(() => expect(warehouseService.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })));
    fireEvent.change(search(), { target: { value: 'PEB' } });
    await waitFor(() => expect(warehouseService.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'PEB', page: 1 })));
  });

  it('ignores an older response after a newer search has completed', async () => {
    const older = deferred();
    warehouseService.list.mockReturnValueOnce(older.promise);
    open();
    warehouseService.list.mockResolvedValue(page([mockWarehouses[1]]));
    fireEvent.change(search(), { target: { value: 'Storage' } });
    await screen.findByText('#2');
    await act(async () => older.resolve(page([mockWarehouses[0]])));
    expect(screen.queryByText('#1')).not.toBeInTheDocument();
    expect(screen.getByText('1 of 1 results')).toBeInTheDocument();
  });

  it('keeps existing cards visible when a refresh fails', async () => {
    open();
    await loaded();
    warehouseService.list.mockRejectedValueOnce(new Error('Server unavailable'));
    fireEvent.change(search(), { target: { value: 'PEB' } });
    expect(await screen.findByText('Error: Server unavailable')).toBeInTheDocument();
    expect(screen.getByText('#1')).toBeInTheDocument();
  });

  it.each([401, 403])('clears cached cards and their notes when a refresh rejects access with %s', async status => {
    const row = { ...mockWarehouses[0], imageLabels: {}, fieldReviewSummary: { warehouseId: 1,
      activeCount: 1, activeFieldKeys: ['ratePerSqft'],
      activeFields: [{ fieldKey: 'ratePerSqft', comment: 'Previously visible note.' }], canOpen: false, reviewId: null } };
    warehouseService.list.mockResolvedValue(page([row]));
    open();
    await loaded();
    fireEvent.click(within(cardFor(1)).getByRole('button', { name: /View$/ }));
    expect(screen.getByRole('note', { name: 'Rate per sq ft review note' })).toBeInTheDocument();
    warehouseService.list.mockRejectedValueOnce({ response: { status }, message: 'Access revoked.' });
    act(() => window.dispatchEvent(new Event('warehouse-field-review-updated')));
    await waitFor(() => expect(screen.queryByText('#1')).not.toBeInTheDocument());
    expect(screen.queryByText('Previously visible note.')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Dashboard mutations', () => {
  it.each([true, false])('handles visibility update success=%s without leaving stale state', async succeeds => {
    localStorage.setItem('warehouse-view-preference', 'cards');
    const update = deferred();
    warehouseService.update.mockReturnValue(update.promise);
    open();
    await loaded();
    const status = () => screen.getByText('#1').closest('.simple-warehouse-card').querySelector('[title="Click to toggle visibility"]');
    fireEvent.click(status());
    expect(status()).toHaveTextContent('hidden');
    expect(warehouseService.update).toHaveBeenCalledWith(1, expect.objectContaining({ visibility: false }));
    warehouseService.list.mockResolvedValue(page([{ ...mockWarehouses[0], visibility: false }, mockWarehouses[1]]));
    await act(async () => {
      if (succeeds) update.resolve({ ...mockWarehouses[0], visibility: false });
      else update.reject(new Error('Update failed'));
    });
    await waitFor(() => expect(warehouseService.list).toHaveBeenCalledTimes(succeeds ? 2 : 1));
    expect(status()).toHaveTextContent(succeeds ? 'hidden' : 'visible');
  });

  it.each([
    [{ warehouseId: 73, submissionId: 'submission-73' }, 'Warehouse created', 2],
    [{ warehouseId: null, submissionId: 'pending-73' }, 'Submitted for review', 1],
  ])('handles the submission receipt %j', async (receipt, title, calls) => {
    warehouseService.create.mockResolvedValue(receipt);
    open();
    await loaded();
    fireEvent.click(screen.getByText('Add Warehouse').closest('button'));
    fireEvent.click(await screen.findByText('Submit warehouse'));
    expect(warehouseService.create).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByText('Yes, Create'));
    expect((await screen.findAllByText(title)).length).toBeGreaterThan(0);
    expect(screen.getByText(receipt.warehouseId ? /was published at submission/ : /was sent for admin review/)).toBeInTheDocument();
    await waitFor(() => expect(warehouseService.list).toHaveBeenCalledTimes(calls));
    expect(screen.queryByRole('dialog', { name: 'Warehouse editor' })).not.toBeInTheDocument();
  });

  it('one confirmation sends only one create if the response is lost', async () => {
    warehouseService.create.mockRejectedValue(new Error('Network Error'));
    open();
    await loaded();
    fireEvent.click(screen.getByText('Add Warehouse').closest('button'));
    fireEvent.click(await screen.findByText('Submit warehouse'));
    fireEvent.click(await screen.findByText('Yes, Create'));
    await screen.findByText(/Failed to create warehouse/, {}, { timeout: 3000 });
    expect(warehouseService.create).toHaveBeenCalledOnce();
    expect(screen.getByRole('dialog', { name: 'Warehouse editor' })).toBeInTheDocument();
  });

  it('does not create when confirmation is cancelled', async () => {
    open();
    await loaded();
    fireEvent.click(screen.getByText('Add Warehouse').closest('button'));
    fireEvent.click(await screen.findByText('Submit warehouse'));
    fireEvent.click(await screen.findByText('Cancel', { selector: 'button span' }));
    expect(warehouseService.create).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Warehouse editor' })).toBeInTheDocument();
  });

  it('requires confirmation before deleting a warehouse', async () => {
    warehouseService.delete.mockResolvedValue({ status: 204 });
    open();
    await loaded();
    warehouseService.list.mockResolvedValue(page([mockWarehouses[1]]));
    fireEvent.click(within(cardFor(1)).getByRole('button', { name: /Delete/ }));
    expect(warehouseService.delete).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByText('Yes, Delete'));
    await waitFor(() => expect(warehouseService.delete).toHaveBeenCalledWith(1));
    await waitFor(() => expect(screen.queryByText('#1')).not.toBeInTheDocument());
  });
});

describe('Dashboard mutation and session regressions', () => {
  it('dismisses an unsubmitted confirmation when access changes', async () => {
    const view = renderWithProviders(<AuthContext.Provider value={auth}><Dashboard /></AuthContext.Provider>);
    await loaded();
    fireEvent.click(within(cardFor(1)).getByRole('button', { name: /Edit/ }));
    fireEvent.click(await screen.findByText('Submit warehouse'));
    await screen.findByText('Yes, Update');
    view.rerender(<AuthContext.Provider value={{ ...auth, user: { capabilities: {} } }}><Dashboard /></AuthContext.Provider>);
    await waitFor(() => expect(screen.queryByText('Yes, Update')).not.toBeInTheDocument());
    expect(warehouseService.update).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Warehouse editor' })).not.toBeInTheDocument();
  });

  it('ignores an old contact prefill after closing and reopening the same warehouse', async () => {
    const old = deferred();
    warehouseService.getContactNumber.mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce({ contactNumber: 'new contact' });
    open();
    await loaded();
    fireEvent.click(within(cardFor(1)).getByRole('button', { name: /Edit/ }));
    fireEvent.click(await screen.findByText('Cancel editor'));
    fireEvent.click(within(cardFor(1)).getByRole('button', { name: /Edit/ }));
    await waitFor(() => expect(screen.getByTestId('editor-contact')).toHaveTextContent('new contact'));
    await act(async () => old.resolve({ contactNumber: 'old contact' }));
    expect(screen.getByTestId('editor-contact')).toHaveTextContent('new contact');
  });

  it('does not let a pending save close or replace a later editor after an identity change', async () => {
    const pending = deferred();
    warehouseService.update.mockReturnValueOnce(pending.promise);
    const view = renderWithProviders(<AuthContext.Provider value={auth}><Dashboard /></AuthContext.Provider>);
    await loaded();
    fireEvent.click(within(cardFor(1)).getByRole('button', { name: /Edit/ }));
    fireEvent.click(await screen.findByText('Submit warehouse'));
    fireEvent.click(await screen.findByText('Yes, Update'));
    await waitFor(() => expect(warehouseService.update).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Cancel', { selector: 'button span' }).closest('button')).toBeDisabled();
    view.rerender(<AuthContext.Provider value={{ ...auth, user: { ...auth.user, email: 'another@wareongo.com' } }}><Dashboard /></AuthContext.Provider>);
    await loaded();
    fireEvent.click(within(cardFor(2)).getByRole('button', { name: /Edit/ }));
    await screen.findByText('Editing 2');
    await act(async () => pending.resolve({ ...mockWarehouses[0], address: 'Old session edit' }));
    expect(screen.getByRole('dialog', { name: 'Warehouse editor' })).toHaveTextContent('Editing 2');
    expect(screen.queryByText('Old session edit')).not.toBeInTheDocument();
    expect(warehouseService.list).toHaveBeenCalledTimes(2);
  });

  it('refreshes the active filter after an edit removes a matching warehouse', async () => {
    warehouseService.list.mockResolvedValue(page([mockWarehouses[0]]));
    warehouseService.update.mockResolvedValue({ ...mockWarehouses[0], warehouseType: 'PEB' });
    open();
    await loaded();
    fireEvent.change(search(), { target: { value: 'Industrial' } });
    await waitFor(() => expect(warehouseService.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'Industrial' })));
    fireEvent.click(within(cardFor(1)).getByRole('button', { name: /Edit/ }));
    fireEvent.click(await screen.findByText('Submit warehouse'));
    warehouseService.list.mockResolvedValue(page([]));
    fireEvent.click(await screen.findByText('Yes, Update'));
    expect(await screen.findByText('0 of 0 results')).toBeInTheDocument();
    expect(screen.queryByText('#1')).not.toBeInTheDocument();
    expect(warehouseService.update).toHaveBeenCalledWith(1, expect.objectContaining({ warehouseType: 'PEB' }));
  });

  it('invalidates the open viewport after deletion without fetching all coordinates', async () => {
    localStorage.setItem('warehouse-view-preference', 'cards');
    warehouseService.delete.mockResolvedValue({ status: 204 });
    open();
    await loaded();
    fireEvent.click(screen.getByText('Show Map').closest('button'));
    expect(await screen.findByTestId('map')).toHaveAttribute('data-refresh', '0');
    warehouseService.list.mockResolvedValue(page([mockWarehouses[1]]));
    fireEvent.click(screen.getAllByText('Delete')[0]);
    fireEvent.click(await screen.findByText('Yes, Delete'));
    await waitFor(() => expect(screen.getByTestId('map')).toHaveAttribute('data-refresh', '1'));
    expect(warehouseService.getCoordinates).not.toHaveBeenCalled();
  });

  it('refreshes the current search when deletion finishes after the search changes', async () => {
    const deletion = deferred();
    warehouseService.delete.mockReturnValue(deletion.promise);
    open();
    await loaded();
    fireEvent.click(within(cardFor(1)).getByRole('button', { name: /Delete/ }));
    fireEvent.click(await screen.findByText('Yes, Delete'));
    warehouseService.list.mockImplementation(params => Promise.resolve(params.search ? page([mockWarehouses[1]]) : page()));
    fireEvent.change(search(), { target: { value: 'Storage' } });
    await waitFor(() => expect(warehouseService.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'Storage' })));
    await act(async () => deletion.resolve({ status: 204 }));
    await waitFor(() => expect(warehouseService.list).toHaveBeenCalledTimes(3));
    expect(warehouseService.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'Storage' }));
    expect(screen.getByText('1 of 1 results')).toBeInTheDocument();
    expect(screen.queryByText('#1')).not.toBeInTheDocument();
  });

  it('refreshes the server total and cards after deletion', async () => {
    warehouseService.delete.mockResolvedValue({ status: 204 });
    open();
    await loaded();
    warehouseService.list.mockResolvedValue(page([mockWarehouses[1]], 1));
    fireEvent.click(within(cardFor(1)).getByRole('button', { name: /Delete/ }));
    fireEvent.click(await screen.findByText('Yes, Delete'));
    expect(await screen.findByText('1 of 1 results')).toBeInTheDocument();
    expect(screen.queryByText('#1')).not.toBeInTheDocument();
  });

  it('returns to the preceding page when its last warehouse is deleted', async () => {
    const last = { ...mockWarehouses[0], id: 21 };
    warehouseService.list.mockImplementation(({ page: requested }) => Promise.resolve(requested === 2 ? page([last], 21) : page(mockWarehouses, 21)));
    warehouseService.delete.mockResolvedValue({ status: 204 });
    open();
    await loaded();
    await settleDebounce();
    fireEvent.click(screen.getByTitle('2'));
    await screen.findByText('#21');
    warehouseService.list.mockImplementation(({ page: requested }) => Promise.resolve(requested === 2 ? page([], 20) : page(mockWarehouses, 20)));
    fireEvent.click(within(cardFor(21)).getByRole('button', { name: /Delete/ }));
    fireEvent.click(await screen.findByText('Yes, Delete'));
    await loaded();
    expect(screen.getByText('2 of 20 results')).toBeInTheDocument();
    expect(warehouseService.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 }));
  });

  it('does not return to page one when a temporary search is erased before debounce', async () => {
    warehouseService.list.mockResolvedValue(page(mockWarehouses, 42));
    open();
    await loaded();
    await settleDebounce();
    fireEvent.click(screen.getByTitle('2'));
    await waitFor(() => expect(warehouseService.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })));
    const calls = warehouseService.list.mock.calls.length;
    fireEvent.change(search(), { target: { value: 'temporary' } });
    fireEvent.change(search(), { target: { value: '' } });
    await settleDebounce();
    expect(warehouseService.list).toHaveBeenCalledTimes(calls);
    expect(screen.getByTitle('2')).toHaveClass('ant-pagination-item-active');
  });

  it('discards an in-flight page when dashboard access is revoked', async () => {
    const request = deferred();
    warehouseService.list.mockReturnValueOnce(request.promise);
    const view = renderWithProviders(<AuthContext.Provider value={auth}><Dashboard /></AuthContext.Provider>);
    const denied = { ...auth, user: { capabilities: { DASHBOARD: false } } };
    view.rerender(<AuthContext.Provider value={denied}><Dashboard /></AuthContext.Provider>);
    await act(async () => request.resolve(page()));
    warehouseService.list.mockReturnValue(new Promise(() => {}));
    view.rerender(<AuthContext.Provider value={auth}><Dashboard /></AuthContext.Provider>);
    expect(screen.queryByText('#1')).not.toBeInTheDocument();
    expect(screen.queryByText('2 of 2 results')).not.toBeInTheDocument();
  });

  it('unmounts the viewport when dashboard access is revoked', async () => {
    localStorage.setItem('warehouse-view-preference', 'cards');
    const view = renderWithProviders(<AuthContext.Provider value={auth}><Dashboard /></AuthContext.Provider>);
    await loaded();
    fireEvent.click(screen.getByText('Show Map').closest('button'));
    expect(await screen.findByTestId('map')).toHaveAttribute('data-active', 'true');
    const denied = { ...auth, user: { capabilities: { DASHBOARD: false } } };
    view.rerender(<AuthContext.Provider value={denied}><Dashboard /></AuthContext.Provider>);
    expect(screen.queryByTestId('map')).not.toBeInTheDocument();
    await act(async () => { view.rerender(<AuthContext.Provider value={auth}><Dashboard /></AuthContext.Provider>); });
    expect(screen.getByTestId('map')).toHaveAttribute('data-active', 'true');
    expect(warehouseService.getCoordinates).not.toHaveBeenCalled();
  });
});


describe('warehouse access controls', () => {
  const viewer = {
    email: 'editor@wareongo.com',
    capabilities: { DASHBOARD: true, WAREHOUSE_VIEW_OWN: true, WAREHOUSE_VIEW_ALL: true },
  };
  it('read-only access hides create, edit and visibility controls', async () => {
    open({ ...auth, user: viewer });
    await loaded();
    expect(screen.queryByRole('button', { name: /Add Warehouse$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Toggle visibility/ })).not.toBeInTheDocument();
    expect(within(cardFor(1)).getByRole('button', { name: /View$/ })).toBeInTheDocument();
  });
  it('edit-own with view-all offers limited editing of other entries without fetching contact details', async () => {
    warehouseService.list.mockResolvedValue(page([
      { ...mockWarehouses[0], uploadedBy: 'EDITOR@wareongo.com' },
      { ...mockWarehouses[1], uploadedBy: 'other@wareongo.com' },
    ]));
    open({ ...auth, user: { ...viewer, capabilities: { ...viewer.capabilities, WAREHOUSE_EDIT_OWN: true } } });
    await loaded();
    const ownCard = within(cardFor(1));
    const otherCard = within(cardFor(2));
    const editOwn = ownCard.getByRole('button', { name: /Edit$/ });
    expect(editOwn).toBeInTheDocument();
    expect(otherCard.queryByRole('button', { name: /Edit$/ })).not.toBeInTheDocument();
    expect(screen.getByText('Add Warehouse', { exact: true }).closest('button')).toBeVisible();
    expect(otherCard.queryByRole('button', { name: /Toggle visibility/ })).not.toBeInTheDocument();
    fireEvent.click(otherCard.getByRole('button', { name: /Edit availability$/ }));
    const limitedEditor = await screen.findByRole('dialog', { name: 'Warehouse editor' });
    expect(limitedEditor).toHaveAttribute('data-availability-only', 'true');
    expect(warehouseService.getContactNumber).not.toHaveBeenCalled();
    fireEvent.click(within(limitedEditor).getByRole('button', { name: 'Cancel editor' }));
    fireEvent.click(editOwn);
    expect(await screen.findByRole('dialog', { name: 'Warehouse editor' })).toHaveAttribute('data-availability-only', 'false');
    expect(warehouseService.getContactNumber).toHaveBeenCalledWith(1, expect.any(String));
  });
  it('clears loaded rows while refetching after view-all is revoked', async () => {
    const session = { ...auth, user: viewer };
    const view = renderWithProviders(<AuthContext.Provider value={session}><Dashboard /></AuthContext.Provider>);
    await loaded();
    const ownPage = deferred();
    warehouseService.list.mockReturnValue(ownPage.promise);
    view.rerender(<AuthContext.Provider value={{ ...session, user: { ...viewer, capabilities: { ...viewer.capabilities, WAREHOUSE_VIEW_ALL: false } } }}><Dashboard /></AuthContext.Provider>);
    await waitFor(() => expect(screen.queryByText('#2')).not.toBeInTheDocument());
    await act(async () => ownPage.resolve(page([mockWarehouses[0]])));
    await loaded();
    expect(screen.queryByText('#2')).not.toBeInTheDocument();
    expect(warehouseService.list).toHaveBeenCalledTimes(2);
  });
});
