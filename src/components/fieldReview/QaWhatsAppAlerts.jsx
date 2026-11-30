import { useEffect, useRef, useState } from 'react';
import { Button, Switch } from 'antd';
import { fieldReviewService } from '../../services/fieldReviewService';

export default function QaWhatsAppAlerts() {
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const lifetime = useRef(null);
  const pending = useRef(false);

  useEffect(() => {
    const refresh = () => {
      if (!pending.current) setRevision(value => value + 1);
    };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    setLoading(true);
    setError('');
    fieldReviewService.whatsappAlerts(controller.signal)
      .then(value => { if (!controller.signal.aborted) setSettings(value); })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSettings(null);
          setError('Could not load WhatsApp alerts.');
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);

  const change = async enabled => {
    if (pending.current || loading || !settings) return;
    const signal = lifetime.current.signal;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      const value = await fieldReviewService.setWhatsappAlerts(enabled, signal);
      if (!signal.aborted) setSettings(value);
    } catch {
      if (!signal.aborted) {
        // A lost response may follow a committed change. Reload before another edit.
        setSettings(null);
        setError('Could not confirm the change. Reload to check the saved setting.');
      }
    } finally {
      pending.current = false;
      if (!signal.aborted) setSaving(false);
    }
  };

  return <div className="fr-whatsapp-alerts">
    <div className="fr-whatsapp-control">
      <label htmlFor="qa-whatsapp-alerts">WhatsApp alerts</label>
      <Switch id="qa-whatsapp-alerts" aria-label="WhatsApp alerts" size="small"
        checked={settings?.enabled ?? false} loading={loading || saving}
        disabled={!settings || loading || saving || (!settings.available && !settings.enabled)}
        onChange={change} />
    </div>
    {settings && !settings.available && <small>WhatsApp alerts are not available yet.</small>}
    {error && <div role="alert" className="fr-whatsapp-error">{error}{' '}
      <Button size="small" type="link" onClick={() => setRevision(value => value + 1)}>Reload setting</Button>
    </div>}
  </div>;
}
