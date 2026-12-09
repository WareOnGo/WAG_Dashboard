import { useId } from 'react';
import { Select } from 'antd';
export default function EmployeeFilter({ label = 'Assigned to', value, onChange, options, multiple = false, disabled = false, loading = false }) {
  const id = useId();
  return <div className="fr-queue-review-filter"><label htmlFor={id}>{label}</label>
    <Select id={id} aria-label={label === 'Assigned to' ? 'Filter by assignee' : label} mode={multiple ? 'multiple' : undefined}
      placeholder={multiple ? 'All employees' : 'All assignees'} allowClear showSearch optionFilterProp="label" maxTagCount="responsive"
      value={value || undefined} onChange={next => onChange(next || (multiple ? [] : ''))} options={options} disabled={disabled} loading={loading} />
  </div>;
}
