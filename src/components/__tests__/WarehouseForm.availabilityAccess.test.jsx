import { it, expect, vi } from 'vitest';
import { screen, fireEvent, act } from '@testing-library/react';
import { renderWithProviders } from '../../test/testUtils';
import WarehouseForm from '../WarehouseForm';

vi.mock('../VisitNotes', () => ({ default: ({ editable }) => <div data-testid="visit-notes" data-editable={String(editable)} /> }));

const original = { id: 124, uploadedBy: 'colleague@wareongo.com', availability: 'Yes',
  status: null, handoverType: null, handoverDate: null, handoverLeadValue: null, handoverLeadUnit: null,
  address: 'Original address', WarehouseData: {}, WarehouseProximity: [], contactNumber: undefined, carpet_area: 'legacy measurement' };
// Resolve the form's actual label association, without scanning every option
// in the read-only sections for each keystroke.
const field = name => {
  const control = document.querySelector(`[aria-label="${name}"]`) ?? screen.getByText(name, { selector: 'label' }).control;
  // Tooltips can contribute an icon description after the visible label.
  expect(control).toHaveAccessibleName(new RegExp(`^${name}(?: |$)`));
  return control;
};
const change = (name, value) => fireEvent.change(field(name), { target: { value } });
const open = (initialData = original) => {
  const onSubmit = vi.fn().mockResolvedValue({});
  renderWithProviders(<WarehouseForm visible availabilityOnly initialData={initialData} onSubmit={onSubmit} onCancel={vi.fn()} />);
  return onSubmit;
};
const saveButton = () => screen.getByText('Update availability').closest('button');
const submit = () => act(async () => {
  expect(saveButton()).toBeEnabled();
  fireEvent.click(saveButton());
});

it('keeps the entire Availability section editable and sends no unrelated fields on incomplete legacy entries', async () => {
  const onSubmit = open();
  for (const label of ['Availability', 'Availability last reviewed', 'Handover mode', 'Lock-in Date', 'Status']) {
    expect(field(label)).not.toBeDisabled();
  }
  for (const text of ['Owner Details', 'Location Details', 'Metadata', 'Visit Notes', 'WOG Verified']) {
    expect(screen.getByText(text, { exact: true })).toBeInTheDocument();
  }
  for (const label of ['Listing Type', 'Address', 'State', 'Contact Number', 'Visibility']) {
    expect(field(label)).toBeDisabled();
  }
  expect(screen.getByText('Add Files').closest('button')).toBeDisabled();
  expect(screen.getByTestId('visit-notes')).toHaveAttribute('data-editable', 'false');
  fireEvent.change(field('Address'), { target: { value: 'Unauthorized change' } });
  expect(field('Address')).toHaveValue(original.address);
  change('Availability', 'No');
  change('Status', 'Ready to move');
  await submit();
  expect(onSubmit).toHaveBeenCalledOnce();
  const payload = onSubmit.mock.calls[0][0];
  // Adding a field to the application's permission list must not expand this contract.
  expect(payload).toEqual({
    availability: 'No', status: 'Ready to move',
    availabilityLastReviewedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    expectedFormValues: expect.objectContaining({ status: null, lockInDate: null }),
    expectedAvailability: { availability: 'Yes', availabilityLastReviewedOn: null },
  });
});

it('requires complete variable handover and preserves inactive fixed timing', async () => {
  const onSubmit = open({ ...original, handoverType: 'FIXED', handoverDate: '2027-01-10' });
  change('Handover mode', 'Variable');
  change('Handover lead time', '2');
  await submit();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(field('Handover unit')).toHaveAttribute('aria-invalid', 'true');
  change('Handover unit', 'Months');
  await submit();
  expect(onSubmit).toHaveBeenCalledOnce();
  expect(onSubmit.mock.calls[0][0]).toEqual({
    handoverType: 'VARIABLE', handoverLeadValue: 2, handoverLeadUnit: 'MONTHS',
    expectedFormValues: expect.objectContaining({ handoverType: 'FIXED', handoverDate: '2027-01-10' }),
  });
});

it('rejects an edited out-of-range lead time', async () => {
  const onSubmit = open({ ...original, handoverType: 'VARIABLE', handoverLeadValue: 1, handoverLeadUnit: 'MONTHS' });
  change('Handover lead time', '121');
  await submit();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(field('Handover lead time')).toHaveAttribute('aria-invalid', 'true');
});

it('does not resend or require correction of unchanged legacy timing during an unrelated edit', async () => {
  const onSubmit = open({ ...original, availabilityLastReviewedOn: '2999-01-01', handoverType: 'VARIABLE', handoverLeadValue: 121, handoverLeadUnit: 'MONTHS' });
  change('Status', 'Under construction');
  await submit();
  expect(onSubmit).toHaveBeenCalledOnce();
  expect(onSubmit.mock.calls[0][0]).toEqual({
    status: 'Under construction', expectedFormValues: expect.objectContaining({ handoverLeadValue: 121 }),
  });
});

it('preserves a failed edit for retry', async () => {
  const onSubmit = open();
  onSubmit.mockRejectedValueOnce(new Error('Save failed'));
  change('Status', 'Ready to move');
  await submit();
  expect(onSubmit).toHaveBeenCalledOnce();
  expect(field('Status')).toHaveValue('Ready to move');
  await submit();
  expect(onSubmit).toHaveBeenCalledTimes(2);
  const [[failed], [retried]] = onSubmit.mock.calls;
  expect(failed).toEqual({ status: 'Ready to move', expectedFormValues: expect.objectContaining({ status: null }) });
  expect(retried).toEqual(failed);
});
