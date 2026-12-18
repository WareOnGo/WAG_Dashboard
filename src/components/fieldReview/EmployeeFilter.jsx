import { useId } from 'react';
import { Select } from 'antd';
export default function EmployeeFilter({ label = 'Assigned to', value, onChange, options, multiple = false, disabled = false, loading = false, error = '' }) {
  const id = useId();
  const empty = loading ? 'Loading employees…' : error ? 'Employee list unavailable' : 'No matching employees';
  return <div className="fr-queue-review-filter"><label htmlFor={id}>{label}</label>
    <Select id={id} aria-label={label === 'Assigned to' ? 'Filter by assignee' : label} mode={multiple ? 'multiple' : undefined}
      notFoundContent={multiple ? <span role="status">{empty}</span> : undefined}
      placeholder={multiple ? 'All employees' : 'All assignees'} allowClear showSearch optionFilterProp="label" maxTagCount="responsive"
      value={value || undefined} onChange={next => onChange(next || (multiple ? [] : ''))} options={options} disabled={disabled} loading={loading} />
  </div>;
}
