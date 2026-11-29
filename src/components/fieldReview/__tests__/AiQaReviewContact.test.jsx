import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from 'antd';
import AuthContext from '../../../contexts/AuthContext';
import AiQaReviewDialog from '../AiQaReviewDialog';
import WarehouseDetailsModal from '../../WarehouseDetailsModal';
import { aiQaService } from '../../../services/aiQaService';
import { warehouseService } from '../../../services/warehouseService';

vi.mock('../../../services/aiQaService', () => ({ aiQaService: { detail: vi.fn(), mutate: vi.fn() } }));
vi.mock('../../../services/warehouseService', () => ({ warehouseService: { getContactNumber: vi.fn() } }));

const savedNumber = '+919111111111';
const currentNumber = '+919222222222';
const field = { key: 'contactNumber', label: 'Contact Number', type: 'text', sensitive: true };
const config = { source: 'warehouse', registry: [field], handoff_mode: 'FIELD_REVIEW' };
const row = () => ({
  warehouse_id: 3533,
  fields: { contactNumber: savedNumber, 'warehouseData.powerKva': '5' },
  stage: 'AI_REVIEW',
  version: 0,
  execution_current: true,
  candidates: [{
    field_key: field.key,
    source: 'MACHINE',
    decision: 'PENDING',
    admin_note: '',
    suggested_note: 'Confirm the contact number.',
    findings: [{ id: 'phone-check', executor: 'CODE', rule_id: 'F.PHONE', case_code: 'REVIEW',
      explanation: 'Confirm the saved phone number.', evidence: [{ field_key: field.key, value: savedNumber }] }]
  }],
  checks: [],
  events: [],
  coverage: { ai_status: 'COMPLETED', not_evaluated: 0, deferred: [] },
  assignment: { assignees: [], activeFields: [] }
});
const providers = (ui) => <AuthContext.Provider value={{ user: { email: 'admin@wareongo.com', isAdmin: true } }}>
  <App>{ui}</App>
</AuthContext.Provider>;
const mount = (props = {}) => render(providers(<AiQaReviewDialog
  runId="run" whid={3533} config={config} warehouse={{ id: 3533, warehouseType: 'PEB' }}
  onClose={vi.fn()} onSaved={vi.fn()} {...props}
/>));

beforeEach(() => {
  vi.clearAllMocks();
  aiQaService.detail.mockResolvedValue(row());
  warehouseService.getContactNumber.mockResolvedValue({ contactNumber: currentNumber });
});

async function requestReveal(reason = 'QA owner verification') {
  fireEvent.click(await screen.findByRole('button', { name: /Show Number/i }));
  const prompt = await screen.findByRole('dialog', { name: 'Reveal contact number' });
  fireEvent.change(within(prompt).getByLabelText('Reason for revealing'), { target: { value: reason } });
  fireEvent.click(within(prompt).getByRole('button', { name: 'Reveal number', exact: true }));
  return prompt;
}

it('uses the shared audited reveal while preserving AI evidence, bare units and the admin draft', async () => {
  mount({ warehouse: { id: 3533, warehouseType: 'PEB', contactNumber: '+919333333333' } });
  const note = await screen.findByLabelText('Review comment for Contact Number');
  fireEvent.change(note, { target: { value: 'Keep this review note.' } });
  expect(screen.getByRole('checkbox', { name: 'Flag Contact Number' })).toBeChecked();
  expect(screen.getByText('Current contact number')).toBeInTheDocument();
  expect(warehouseService.getContactNumber).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: /Show Number/i }));
  const prompt = await screen.findByRole('dialog', { name: 'Reveal contact number' });
  expect(warehouseService.getContactNumber).not.toHaveBeenCalled();
  fireEvent.change(within(prompt).getByLabelText('Reason for revealing'), { target: { value: 'QA owner verification' } });
  fireEvent.click(within(prompt).getByRole('button', { name: 'Reveal number', exact: true }));
  expect(await screen.findByText(currentNumber)).toBeInTheDocument();
  expect(warehouseService.getContactNumber).toHaveBeenCalledExactlyOnceWith(3533, 'QA owner verification');
  expect(note).toHaveValue('Keep this review note.');
  expect(screen.getByRole('checkbox', { name: 'Flag Contact Number' })).toBeChecked();
  expect(screen.queryByText('+919333333333')).not.toBeInTheDocument();
  expect(document.querySelector('[data-review-field="warehouseData.powerKva"]')).toHaveTextContent('5');
  expect(document.querySelector('[data-review-field="warehouseData.powerKva"]')).not.toHaveTextContent('kVA');
  expect(screen.getByText(savedNumber)).toBeInTheDocument();
  expect(aiQaService.mutate).not.toHaveBeenCalled();
});

it('retains the reason and review draft after a failed reveal, then retries the same audited API', async () => {
  warehouseService.getContactNumber.mockRejectedValueOnce(new Error('Contact access is unavailable.'));
  mount();
  const prompt = await requestReveal();
  expect(await within(prompt).findByText('Contact access is unavailable.')).toBeInTheDocument();
  expect(within(prompt).getByLabelText('Reason for revealing')).toHaveValue('QA owner verification');
  expect(screen.getByLabelText('Review comment for Contact Number')).toHaveValue('Confirm the contact number.');
  fireEvent.click(within(prompt).getByRole('button', { name: 'Reveal number', exact: true }));
  expect(await screen.findByText(currentNumber)).toBeInTheDocument();
  expect(warehouseService.getContactNumber).toHaveBeenCalledTimes(2);
  expect(aiQaService.mutate).not.toHaveBeenCalled();
});

it.each(['pilot', 'missing context', 'missing source'])(
  'keeps saved contact evidence without a master reveal when the review has %s', async (condition) => {
    if (condition === 'missing source') {
      const saved = row();
      saved.assignment.unavailable = true;
      aiQaService.detail.mockResolvedValue(saved);
    }
    mount({
      config: condition === 'pilot' ? { ...config, source: 'pilot', handoff_mode: 'STAGED_ONLY' } : config,
      sourceUnavailable: condition === 'missing context'
    });
    await screen.findAllByText(savedNumber);
    expect(screen.queryByRole('button', { name: /Show Number/i })).not.toBeInTheDocument();
    expect(warehouseService.getContactNumber).not.toHaveBeenCalled();
  }
);

it('lets an admin reveal the current contact in assigned history without reopening the review', async () => {
  aiQaService.detail.mockResolvedValue({ ...row(), stage: 'ASSIGNED' });
  mount();
  await requestReveal();
  expect(await screen.findByText(currentNumber)).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: 'Flag Contact Number' })).toBeDisabled();
  expect(aiQaService.mutate).not.toHaveBeenCalled();
});

it('resets the shared contact reveal when the details modal changes warehouse IDs', async () => {
  const details = (id) => providers(<WarehouseDetailsModal visible snapshotOnly contactSource="current"
    warehouse={{ id, warehouseType: 'PEB' }} enableFieldReview={false} onClose={vi.fn()} />);
  const view = render(details(3533));
  await requestReveal();
  expect(await screen.findByText(currentNumber)).toBeInTheDocument();
  view.rerender(details(3534));
  expect(screen.queryByText(currentNumber)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Show Number/i })).toBeInTheDocument();
  await requestReveal('Next warehouse verification');
  expect(await screen.findByText(currentNumber)).toBeInTheDocument();
  await waitFor(() => expect(warehouseService.getContactNumber).toHaveBeenLastCalledWith(3534, 'Next warehouse verification'));
});

it('keeps staged inline contacts out of the master warehouse API', async () => {
  render(providers(<WarehouseDetailsModal visible snapshotOnly contactSource="current"
    warehouse={{ id: 'staged-uuid', warehouseType: 'PEB', contactNumber: currentNumber }}
    enableFieldReview={false} onClose={vi.fn()} />));
  fireEvent.click(screen.getByRole('button', { name: /Show Number/i }));
  expect(await screen.findByText(currentNumber)).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Reveal contact number' })).not.toBeInTheDocument();
  expect(warehouseService.getContactNumber).not.toHaveBeenCalled();
});
