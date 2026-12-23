// Keep captured QA evidence and explicitly reviewed context separate from the
// current warehouse display data. Current values must not rewrite findings.
export function reviewFieldValue(row, key) {
  const context = row.manual_fields?.find((field) => field.key === key);
  return context ? context.value : row.fields[key];
}

export function snapshotWarehouse(row, context = {}) {
  const warehouse = {
    ...context,
    id: row.warehouse_id,
    WarehouseData: { ...(context.WarehouseData || context.warehouseData) },
    imageLabels: context.imageLabels || {}
  };
  for (const [key, value] of Object.entries(row.fields)) {
    // Private QA summaries must never overwrite real values in the details view.
    if (['media', 'contactNumber', 'alt_phone_number', 'ownerAltPoc', 'googleLocation'].includes(key)) continue;
    if (key.startsWith('warehouseData.')) warehouse.WarehouseData[key.slice('warehouseData.'.length)] = value;
    else if (key === 'availabilityReview' || key === 'handover') Object.assign(warehouse, value);
    else warehouse[key] = value;
  }
  const media = row.manual_fields?.find((field) => field.key === 'media');
  if (media) {
    warehouse.media = media.value;
    // The same gallery must appear in the view, confirmation and server guard.
    // Retain display variants only for originals present in that gallery.
    const imageRecords = Array.isArray(context.images) ? context.images : [];
    warehouse.images = media.value.images.map((originalUrl) => (
      imageRecords.find((image) => image.originalUrl === originalUrl) || { originalUrl }
    ));
  }
  return warehouse;
}

export function initialReview(row) {
  return Object.fromEntries(
    row.candidates.map((candidate) => {
      const suggestion =
        candidate.suggested_note ??
        [...new Set(candidate.findings.map((finding) => finding.explanation))].join('\n').slice(0, 500);
      return [
        candidate.field_key,
        {
          selected: candidate.decision !== 'REJECTED',
          note: candidate.decision === 'REJECTED' ? suggestion : candidate.admin_note || suggestion,
          rejectionNote: candidate.decision === 'REJECTED' ? candidate.admin_note : '',
          reason: candidate.decision_reason || '',
          missedRule: candidate.missed_rule_id || ''
        }
      ];
    })
  );
}

export function reviewPayload(row, draft) {
  const machineKeys = new Set(
    row.candidates
      .filter((candidate) => candidate.source === 'MACHINE')
      .map((candidate) => candidate.field_key)
  );
  return {
    machine: [...machineKeys].map((field_key) => ({
      field_key,
      decision: draft[field_key].selected ? 'APPROVED' : 'REJECTED',
      note: (draft[field_key].selected ? draft[field_key].note : draft[field_key].rejectionNote).trim(),
      reason: draft[field_key].selected ? null : draft[field_key].reason
    })),
    human: Object.entries(draft)
      .filter(([key, field]) => field.selected && !machineKeys.has(key))
      .map(([field_key, field]) => {
        const context = row.manual_fields?.find((item) => item.key === field_key);
        return {
          field_key,
          note: field.note.trim(),
          missed_rule_id: field.missedRule || null,
          ...(context?.context_hash ? { context_hash: context.context_hash } : {})
        };
      })
  };
}
