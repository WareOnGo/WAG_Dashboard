export const AI_QA_STAGES = [
  { value: 'AI_REVIEW', label: 'Pending review', color: 'purple' },
  { value: 'APPROVED', label: 'Approved for assignment', color: 'green' },
  { value: 'ASSIGNED_LOCAL', label: 'Approved for assignment', color: 'green' },
  { value: 'ASSIGNED', label: 'Assigned to employee', color: 'green' },
  { value: 'STALE', label: 'Needs fresh evaluation', color: 'orange' },
  { value: 'DISMISSED', label: 'Dismissed', color: 'default' },
  { value: 'SUPERSEDED', label: 'Previous evaluation', color: 'default' }
];

export const aiQaStage = (value) =>
  AI_QA_STAGES.find((stage) => stage.value === value) || { label: 'Unknown stage', color: 'default' };

export const REVIEW_STAGES = [...AI_QA_STAGES.filter(s => !['ASSIGNED_LOCAL', 'SUPERSEDED'].includes(s.value)),
  { value: 'employee', label: 'Awaiting employee' }, { value: 'verify', label: 'To verify' }, { value: 'previous', label: 'Previously flagged' }];
