import { useEffect, useState } from 'react';
import { aiQaService } from '../../services/aiQaService';

export default function useReviewFilterOptions(revision) {
  const [state, setState] = useState({ options: {}, loading: true, error: '' });
  useEffect(() => {
    const controller = new AbortController();
    setState(current => ({ ...current, loading: true, error: '' }));
    aiQaService.options(controller.signal).then(options => {
      if (!controller.signal.aborted) setState({ options, loading: false, error: '' });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ options: {}, loading: false, error: error.message || 'Could not load filters.' });
    });
    return () => controller.abort();
  }, [revision]);
  return state;
}
