import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from 'antd';
import AuthContext from '../../../contexts/AuthContext';
import AiQaReviewDialog from '../AiQaReviewDialog';
import { aiQaService } from '../../../services/aiQaService';

vi.mock('../../../services/aiQaService', () => ({ aiQaService: { detail: vi.fn(), mutate: vi.fn() } }));

const power = 'warehouseData.powerKva';
const gallery = {
  images: ['https://media.example/warehouse.jpg'],
  videos: ['https://media.example/walkthrough.mp4'],
  docs: ['https://media.example/plan.pdf']
};
const media = {
  key: 'media', label: 'Media section', type: 'media', section: 'Media', value: gallery,
  version: 2, context_hash: 'a'.repeat(64), lastEditedBy: 'editor@wareongo.com'
};
const config = {
  source: 'warehouse', handoff_mode: 'FIELD_REVIEW',
  registry: [{ key: power, label: 'Power', type: 'text' }]
};
const row = () => ({
  warehouse_id: 3533, fields: { [power]: '5' }, stage: 'AI_REVIEW', version: 0,
  execution_current: true, manual_fields: [media],
  candidates: [{
    field_key: power, source: 'MACHINE', decision: 'PENDING', admin_note: '',
    suggested_note: 'Confirm the power unit.', findings: []
  }],
  checks: [], events: [], coverage: { ai_status: 'COMPLETED', not_evaluated: 0, deferred: [] },
  assignment: { assignees: [{ id: 2, name: 'Employee' }], defaultAssigneeId: 2, activeFields: [] }
});
const mount = () => render(<AuthContext.Provider value={{ user: { email: 'admin@wareongo.com', isAdmin: true } }}>
  <App><AiQaReviewDialog runId="run" whid={3533} config={config}
    warehouse={{ id: 3533, warehouseType: 'PEB', images: [{ originalUrl: 'https://media.example/old.jpg' }] }}
    onClose={vi.fn()} onSaved={vi.fn()} /></App>
</AuthContext.Provider>);
const toolbar = () => within(document.querySelector('.fr-create-toolbar'));
const reviewFlags = () => fireEvent.click(toolbar().getByRole('button', { name: 'Review flags' }));

beforeEach(() => {
  vi.clearAllMocks();
  aiQaService.detail.mockResolvedValue(row());
});

it('keeps the automatic count separate from visible photos and assigns one media decision', async () => {
  const saved = row();
  saved.fields.media = { imageCount: 0, verified: true };
  saved.candidates.push({ field_key: 'media', source: 'MACHINE', decision: 'PENDING',
    suggested_note: 'Check the gallery.', findings: [] });
  aiQaService.detail.mockResolvedValue(saved);
  mount();
  expect(await screen.findByText(/QA counted 0 distinct saved photos/)).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'Flag Media section' })).toBeChecked();
  expect(document.querySelector('img[src="https://media.example/warehouse.jpg"]')).toBeInTheDocument();
});

it('distinguishes a human media flag from an AI finding and blocks review without a comment', async () => {
  mount();
  const checkbox = await screen.findByRole('checkbox', { name: 'Flag Media section' });
  expect(checkbox).not.toBeChecked();
  expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  expect(document.querySelector('img[src="https://media.example/warehouse.jpg"]')).toBeInTheDocument();
  expect(document.querySelector('img[src="https://media.example/old.jpg"]')).not.toBeInTheDocument();
  fireEvent.click(checkbox);
  const section = within(document.querySelector('[data-review-field="media"]'));
  expect(section.getByText('Human flagged').closest('.ant-tag')).toHaveClass('fr-origin-human');
  expect(screen.getByText('AI flagged').closest('.ant-tag')).toHaveClass('fr-origin-ai');
  expect(section.queryByText('Which check missed this?')).not.toBeInTheDocument();
  reviewFlags();
  expect(screen.getByRole('alert')).toHaveTextContent('Add a comment to every selected field.');
  expect(screen.queryByRole('dialog', { name: 'Confirm flags for warehouse #3533' })).not.toBeInTheDocument();
  expect(checkbox).toBeChecked();
  expect(aiQaService.mutate).not.toHaveBeenCalled();
  fireEvent.change(section.getByLabelText('Review comment for Media section'), { target: { value: 'Check the gallery.' } });
  reviewFlags();
  const dialog = await screen.findByRole('dialog', { name: 'Confirm flags for warehouse #3533' });
  expect(within(dialog).getByText('Check the gallery.')).toBeInTheDocument();
  expect(aiQaService.mutate).not.toHaveBeenCalled();
});

it('confirms the reviewed gallery and its revision alongside the AI finding exactly once', async () => {
  mount();
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Flag Media section' }));
  const section = within(document.querySelector('[data-review-field="media"]'));
  fireEvent.change(section.getByLabelText('Review comment for Media section'), { target: { value: 'Verify the photos and floor plan.' } });
  reviewFlags();
  const confirmation = within(await screen.findByRole('dialog', { name: 'Confirm flags for warehouse #3533' }));
  const mediaRow = within(confirmation.getByRole('rowheader', { name: 'Media section' }).closest('tr'));
  expect(mediaRow.getByText('Human')).toHaveClass('fr-origin-human');
  expect(mediaRow.getByText('Verify the photos and floor plan.')).toBeInTheDocument();
  expect(mediaRow.getByText('editor@wareongo.com')).toBeInTheDocument();
  expect(mediaRow.getByRole('link', { name: 'plan.pdf' })).toHaveAttribute('href', gallery.docs[0]);
  expect(mediaRow.getByRole('img', { name: 'warehouse.jpg' })).toHaveAttribute('src', gallery.images[0]);

  const saved = { ...row(), version: 1, stage: 'ASSIGNED', candidates: [
    { ...row().candidates[0], decision: 'APPROVED', admin_note: 'Confirm the power unit.' },
    { field_key: 'media', source: 'ADMIN', decision: 'APPROVED', admin_note: 'Verify the photos and floor plan.', findings: [] }
  ] };
  aiQaService.mutate.mockResolvedValue(saved);
  aiQaService.detail.mockResolvedValue(saved);
  fireEvent.click(confirmation.getByRole('button', { name: 'Confirm & flag for review' }));
  await waitFor(() => expect(aiQaService.mutate).toHaveBeenCalledExactlyOnceWith('run', 3533, 'confirm', {
    expected_version: 0, assignee_id: 2, review: {
      machine: [{ field_key: power, decision: 'APPROVED', note: 'Confirm the power unit.', reason: null }],
      human: [{ field_key: 'media', note: 'Verify the photos and floor plan.', missed_rule_id: null, context_hash: media.context_hash }]
    }
  }));
  const savedSection = () => within(document.querySelector('[data-review-field="media"]'));
  const flag = () => savedSection().getByRole('checkbox', { name: 'Flag Media section' });
  await waitFor(() => expect(flag()).toBeDisabled());
  expect(flag()).toBeChecked();
  expect(savedSection().getByLabelText('Review comment for Media section')).toHaveValue('Verify the photos and floor plan.');
  expect(aiQaService.mutate).toHaveBeenCalledOnce();
});

it('preserves a stale media draft and offers reload without retrying assignment', async () => {
  aiQaService.mutate.mockRejectedValue(Object.assign(new Error('The media section changed while you were reviewing.'), { status: 409, code: 'QA_CONTEXT_CHANGED' }));
  mount();
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Flag Media section' }));
  fireEvent.change(screen.getByLabelText('Review comment for Media section'), { target: { value: 'Verify these images.' } });
  reviewFlags();
  const confirmation = within(await screen.findByRole('dialog', { name: 'Confirm flags for warehouse #3533' }));
  fireEvent.click(confirmation.getByRole('button', { name: 'Confirm & flag for review' }));
  expect(await confirmation.findByText('The media section changed while you were reviewing.')).toBeInTheDocument();
  expect(confirmation.getByRole('button', { name: 'Reload review' })).toBeInTheDocument();
  expect(confirmation.getByRole('button', { name: 'Confirm & flag for review' })).toBeDisabled();
  expect(screen.getByLabelText('Review comment for Media section')).toHaveValue('Verify these images.');
  expect(aiQaService.mutate).toHaveBeenCalledTimes(1);
});

it('can flag an empty gallery without displaying older context photos', async () => {
  aiQaService.detail.mockResolvedValue({ ...row(), manual_fields: [{ ...media, value: { images: [], videos: [], docs: [] } }] });
  mount();
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Flag Media section' }));
  expect(screen.getByText('No media uploaded')).toBeInTheDocument();
  expect(document.querySelector('img[src="https://media.example/old.jpg"]')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Review comment for Media section'), { target: { value: 'Please upload warehouse photos.' } });
  reviewFlags();
  const confirmation = within(await screen.findByRole('dialog', { name: 'Confirm flags for warehouse #3533' }));
  expect(confirmation.getByText('No media uploaded')).toBeInTheDocument();
});

it('retains the existing AI flow when an older backend has no manual media context', async () => {
  aiQaService.detail.mockResolvedValue({ ...row(), manual_fields: undefined });
  mount();
  expect(await screen.findByRole('checkbox', { name: 'Flag Power' })).toBeChecked();
  expect(screen.queryByRole('checkbox', { name: 'Flag Media section' })).not.toBeInTheDocument();
  expect(document.querySelector('img[src="https://media.example/old.jpg"]')).toBeInTheDocument();
});
