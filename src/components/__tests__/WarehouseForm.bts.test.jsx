import { test, expect, vi } from 'vitest';
import { screen, fireEvent, act } from '@testing-library/react';
import { renderWithProviders } from '../../test/testUtils';
import { btsForm, btsOptionalPaths } from '../../test/btsFormFixture';
import { completePptForm } from '../../test/pptFormFixture';
import WarehouseForm from '../WarehouseForm';
vi.mock('../VisitNotes', () => ({ default: () => null }));
const input = key => key === 'compliances' ? screen.getByPlaceholderText('Compliance details')
  : document.querySelector(`[data-field="${key}"]`);
const change = (key, value) => fireEvent.change(input(key), { target: { value } });
const submit = () => act(async () => fireEvent.click(document.querySelector('button[type="submit"]')));
const isRequired = key => {
  const control = input(key), group = control.closest('.structured-field');
  return group ? Boolean(group.querySelector('.form-required')) : control.getAttribute('aria-required') === 'true';
};
function open(row = btsForm(), extra = {}) {
  const onSubmit = vi.fn().mockResolvedValue({});
  renderWithProviders(<WarehouseForm visible initialData={row ? { ...row, id: 123, WarehouseData: row.warehouseData } : null}
    onSubmit={onSubmit} onCancel={vi.fn()} {...extra} />, { auth: { user: { email: 'editor@example.test' } } });
  return onSubmit;
}

test('creates a BTS with only the matrix requirements and authenticated dashboard attribution', async () => {
  const onSubmit = open(null);
  for (const [key, value] of Object.entries({ listing_type: 'Rent', warehouseType: 'BTS', contactPerson: 'QA Owner',
    contactNumber: '9876543210', address: 'QA site', state: 'Delhi', googleLocation: btsForm().googleLocation,
    landType: 'Warehouse CLU', land_parcel_size: '2', handoverType: 'Variable', handoverLeadValue: '9', handoverLeadUnit: 'Months' })) {
    change(key, value);
    if (key === 'state') {
      fireEvent.keyDown(input(key), { key: 'ArrowDown' });
      fireEvent.keyDown(input(key), { key: 'Enter' });
    }
  }
  for (const path of btsOptionalPaths) expect(isRequired(path.split('.').at(-1)), path).toBe(false);
  expect(input('land_parcel_size')).toHaveAttribute('aria-required', 'true');
  expect(input('handoverLeadValue')).toHaveAttribute('aria-required', 'true');
  expect(screen.queryByLabelText(/Employee ID/)).not.toBeInTheDocument();
  await submit();
  expect(onSubmit, [...document.querySelectorAll('[role="alert"]')].map(node => node.textContent).join('; '))
    .toHaveBeenCalledWith(expect.objectContaining({ warehouseType: 'BTS', land_parcel_size: '2 acres',
    ratePerSqft: '', compliances: '', clearHeightFt: null, uploadedBy: 'editor@example.test',
    handoverType: 'VARIABLE', handoverLeadValue: 9, handoverLeadUnit: 'MONTHS',
    warehouseData: expect.objectContaining({ powerKva: null, fireNocAvailable: null, fireSafetyMeasures: null }),
  }));
});

test('BTS edits require land size and handover while optional supplied measurements remain validated', async () => {
  const onSubmit = open({ ...btsForm(), land_parcel_size: null, handoverLeadValue: null });
  await submit();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(input('land_parcel_size')).toHaveAttribute('aria-invalid', 'true');
  expect(input('handoverLeadValue')).toHaveAttribute('aria-invalid', 'true');
  change('land_parcel_size', '2'); change('handoverLeadValue', '9'); change('clearHeightFt', '-1');
  await submit();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(input('clearHeightFt')).toHaveAttribute('aria-invalid', 'true');
  change('clearHeightFt', '');
  await submit();
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

test('switching away from BTS restores requirements and switching back clears obsolete errors', async () => {
  const onSubmit = open();
  change('warehouseType', 'PEB');
  for (const path of btsOptionalPaths) expect(isRequired(path.split('.').at(-1)), path).toBe(true);
  expect(input('land_parcel_size')).not.toHaveAttribute('aria-required', 'true');
  await submit();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(input('clearHeightFt')).toHaveAttribute('aria-invalid', 'true');
  change('warehouseType', 'BTS');
  expect(input('clearHeightFt')).not.toHaveAttribute('aria-invalid', 'true');
  await submit();
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

test('changing type preserves supplied values and BTS permits intentional clearing', async () => {
  const onSubmit = open({ ...completePptForm(), land_parcel_size: '2 acres' });
  change('warehouseType', 'BTS');
  expect(input('clearHeightFt')).toHaveValue('30');
  expect(input('fireNocAvailable')).toHaveValue('No');
  change('warehouseType', 'PEB');
  expect(input('clearHeightFt')).toHaveValue('30');
  change('warehouseType', 'BTS');
  for (const key of ['clearHeightFt', 'ratePerSqft', 'compliances', 'fireNocAvailable', 'washroom_count']) change(key, '');
  await submit();
  expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ warehouseType: 'BTS', clearHeightFt: null,
    ratePerSqft: '', compliances: '', washroom_count: 'Female: 0', warehouseData: expect.objectContaining({ fireNocAvailable: null }) }));
});

test('an availability-only edit does not require access to unrelated missing BTS site fields', async () => {
  const onSubmit = open({ ...btsForm(), land_parcel_size: null }, { availabilityOnly: true });
  change('handoverLeadValue', '10');
  await submit();
  expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ handoverLeadValue: 10 }));
  expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('land_parcel_size');
});
