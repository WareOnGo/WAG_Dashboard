import { createRoot } from 'react-dom/client';
import { App } from 'antd';
import AuthContext from '../src/contexts/AuthContext';
import ProductTheme from '../src/ProductTheme';
import WarehouseDetailsModal from '../src/components/WarehouseDetailsModal';
import AiQaReviewDialog from '../src/components/fieldReview/AiQaReviewDialog';
import '../src/index.css';
import '../src/App.css';

const mode = new URLSearchParams(location.search).get('mode');
const user = { id: 1, isAdmin: mode !== 'viewer', email: 'reviewer@example.test' };
const warehouse = {
  id: 3552, listing_type: 'Lease', warehouseType: 'PEB',
  imageLabels: {}, WarehouseProximity: [], WarehouseData: {},
};
const config = {
  handoff_mode: 'FIELD_REVIEW',
  registry: [{ key: 'listing_type', label: 'Listing Type', type: 'text' }],
};

createRoot(document.getElementById('root')).render(
  <AuthContext.Provider value={{ user, isAuthenticated: true }}><ProductTheme><App>
    {mode === 'ai'
      ? <AiQaReviewDialog runId="layout" whid={3552} config={config} warehouse={warehouse} onClose={() => {}} onSaved={() => {}} />
      : <WarehouseDetailsModal visible warehouse={warehouse} onClose={() => {}} />}
  </App></ProductTheme></AuthContext.Provider>
);
