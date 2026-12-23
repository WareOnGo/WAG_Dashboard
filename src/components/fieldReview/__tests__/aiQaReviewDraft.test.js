import { initialReview, reviewFieldValue, reviewPayload, snapshotWarehouse } from '../aiQaReviewDraft';
import { getMediaFromWarehouse, imageVariant } from '../../../utils/mediaUtils';
import { formatValue } from '../values';

it('keeps bare QA snapshot measurements unitless while retaining normal review formatting', () => {
  for (const key of ['warehouseData.powerKva', 'floorStrengthPerSqm', 'gateSizeFt']) {
    expect(formatValue('5', { key, preserveRecordedUnits: true })).toBe('5');
    expect(formatValue('5', { key })).not.toBe('5');
  }
  expect(formatValue('5 HP', { key: 'warehouseData.powerKva', preserveRecordedUnits: true })).toBe('5 HP');
  expect(formatValue(false, { preserveRecordedUnits: true })).toBe('No');
});

it('preserves the standard warehouse media contract without replacing captured QA values', () => {
  const context = {
    id: 354,
    city: 'Current city',
    contactPerson: 'Warehouse contact',
    media: { images: ['https://media.example/original.jpg'], videos: [], docs: [] },
    images: [
      { originalUrl: 'https://media.example/original.jpg', jpegUrl: 'https://media.example/preview.jpg' }
    ],
    imageLabels: { 'https://media.example/original.jpg': { classification: 'INDOOR' } },
    WarehouseData: { powerKva: '400 kVA', latitude: 12.9 }
  };
  const row = {
    warehouse_id: 354,
    fields: {
      city: 'Reviewed city',
      'warehouseData.powerKva': '250',
      availabilityReview: { availability: 'Yes', availabilityLastReviewedOn: '2026-11-24' }
    }
  };
  const before = structuredClone(context);
  const warehouse = snapshotWarehouse(row, context);
  expect(warehouse).toMatchObject({
    city: 'Reviewed city',
    contactPerson: 'Warehouse contact',
    availability: 'Yes',
    WarehouseData: { powerKva: '250', latitude: 12.9 }
  });
  expect(getMediaFromWarehouse(warehouse).images).toEqual(['https://media.example/original.jpg']);
  expect(imageVariant(warehouse.images, 'https://media.example/original.jpg')).toBe(
    'https://media.example/preview.jpg'
  );
  expect(warehouse.imageLabels).toEqual(context.imageLabels);
  expect(context).toEqual(before);
});

it('keeps the standard legacy-photo fallback and tolerates a snapshot without context', () => {
  const row = { warehouse_id: 354, fields: { 'warehouseData.powerKva': null } };
  const warehouse = snapshotWarehouse(row, { photos: 'https://media.example/legacy.jpg' });
  expect(getMediaFromWarehouse(warehouse).images).toEqual(['https://media.example/legacy.jpg']);
  expect(snapshotWarehouse(row)).toMatchObject({ id: 354, WarehouseData: { powerKva: null } });
});

it('uses the reviewed media gallery exactly, retaining only matching image variants', () => {
  const gallery = { images: ['https://media.example/kept.jpg', 'https://media.example/new.jpg'], videos: [], docs: [] };
  const row = { warehouse_id: 354, fields: { flooringType: 'VDF' }, manual_fields: [{ key: 'media', value: gallery }] };
  const context = {
    media: { images: ['https://media.example/removed.jpg'], videos: ['https://media.example/old.mp4'], docs: [] },
    images: [
      { originalUrl: 'https://media.example/removed.jpg', jpegUrl: 'https://media.example/removed-preview.jpg' },
      { originalUrl: gallery.images[0], jpegUrl: 'https://media.example/kept-preview.jpg' }
    ],
    photos: 'https://media.example/legacy.jpg'
  };
  const warehouse = snapshotWarehouse(row, context);
  expect(getMediaFromWarehouse(warehouse)).toEqual(gallery);
  expect(imageVariant(warehouse.images, gallery.images[0])).toBe('https://media.example/kept-preview.jpg');
  expect(warehouse.images[1]).toEqual({ originalUrl: gallery.images[1] });
  expect(imageVariant(warehouse.images, gallery.images[1])).toBeUndefined();
  expect(reviewFieldValue(row, 'media')).toEqual(gallery);
  expect(reviewFieldValue(row, 'flooringType')).toBe('VDF');
  expect(row.fields).not.toHaveProperty('media');
  expect(context.images).toHaveLength(2);
  const empty = { images: [], videos: [], docs: [] };
  expect(getMediaFromWarehouse(snapshotWarehouse({ ...row, manual_fields: [{ key: 'media', value: empty }] }, context))).toEqual(empty);
});

it('sends the server media context only for a selected human media flag', () => {
  const row = { candidates: [], manual_fields: [{ key: 'media', context_hash: 'a'.repeat(64) }] };
  const draft = { media: { selected: true, note: ' Check the gallery. ' }, flooringType: { selected: true, note: 'Check flooring.' } };
  expect(reviewPayload(row, draft).human).toEqual([
    { field_key: 'media', note: 'Check the gallery.', missed_rule_id: null, context_hash: 'a'.repeat(64) },
    { field_key: 'flooringType', note: 'Check flooring.', missed_rule_id: null }
  ]);
  expect(reviewPayload(row, { ...draft, media: { ...draft.media, selected: false } }).human).toHaveLength(1);
});

it('prefills readable server suggestions while preserving saved notes and rejection feedback', () => {
  const candidate = {
    field_key: 'flooringType',
    decision: 'PENDING',
    admin_note: '',
    suggested_note: 'Flooring Type is missing. Please add it.',
    findings: [{ explanation: 'A required answer is blank or is an exact placeholder.' }]
  };
  const draft = (changes = {}) => initialReview({ candidates: [{ ...candidate, ...changes }] }).flooringType;
  expect(draft().note).toBe(candidate.suggested_note);
  expect(draft({ admin_note: 'My saved note.' }).note).toBe('My saved note.');
  expect(
    draft({ decision: 'REJECTED', admin_note: 'This flag is incorrect.', decision_reason: 'INCORRECT' })
  ).toMatchObject({ selected: false, rejectionNote: 'This flag is incorrect.', reason: 'INCORRECT' });
});

it('keeps phone and photo summaries out of the editable warehouse and assigns one automatic gallery finding', () => {
  const context = { media: { images: ['original.jpg'] }, contactNumber: 'masked', googleLocation: 'link' };
  const row = {
    warehouse_id: 1,
    fields: { media: { imageCount: 1, verified: true }, contactNumber: { validation: 'PHONE_INVALID' }, googleLocation: 'Provided' },
    candidates: [{ field_key: 'media', source: 'MACHINE', decision: 'PENDING', findings: [{ explanation: 'Add photos.' }] }],
    manual_fields: [{ key: 'media', value: context.media, context_hash: 'a'.repeat(64) }]
  };
  expect(snapshotWarehouse(row, context)).toMatchObject(context);
  expect(formatValue(row.fields.contactNumber, { key: 'contactNumber' })).toBe('Invalid number format');
  expect(formatValue(row.fields.media, { key: 'media' })).toContain('1 photo');
  expect(reviewPayload(row, initialReview(row))).toMatchObject({
    machine: [{ field_key: 'media', decision: 'APPROVED' }], human: []
  });
});
