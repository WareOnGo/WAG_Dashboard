import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import QaWhatsAppAlerts from '../QaWhatsAppAlerts';
import { fieldReviewService } from '../../../services/fieldReviewService';

vi.mock('../../../services/fieldReviewService', () => ({ fieldReviewService: {
  whatsappAlerts: vi.fn(), setWhatsappAlerts: vi.fn()
} }));
const toggle = () => screen.getByRole('switch', { name: 'WhatsApp alerts' });
let stored;
beforeEach(() => {
  stored = false;
  fieldReviewService.whatsappAlerts.mockReset().mockImplementation(async () => ({ enabled: stored, available: true }));
  fieldReviewService.setWhatsappAlerts.mockReset().mockImplementation(async enabled => {
    stored = enabled;
    return { enabled, available: true };
  });
});

it('loads the shared setting, saves both directions, and restores it after the panel is reopened', async () => {
  const view = render(<QaWhatsAppAlerts />);
  expect(toggle()).toBeDisabled();
  await waitFor(() => expect(toggle()).toBeEnabled());
  expect(toggle()).not.toBeChecked();
  fireEvent.click(toggle());
  await waitFor(() => expect(toggle()).toBeChecked());
  expect(fieldReviewService.setWhatsappAlerts).toHaveBeenLastCalledWith(true, expect.any(AbortSignal));
  view.unmount();
  render(<QaWhatsAppAlerts />);
  await waitFor(() => expect(toggle()).toBeChecked());
  fireEvent.click(toggle());
  await waitFor(() => expect(toggle()).not.toBeChecked());
  expect(fieldReviewService.setWhatsappAlerts).toHaveBeenLastCalledWith(false, expect.any(AbortSignal));
});

it('waits for the saved state and prevents overlapping changes', async () => {
  let finish;
  fieldReviewService.setWhatsappAlerts.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  render(<QaWhatsAppAlerts />);
  await waitFor(() => expect(toggle()).toBeEnabled());
  fireEvent.click(toggle());
  expect(toggle()).toBeDisabled();
  expect(toggle()).not.toBeChecked();
  fireEvent.click(toggle());
  expect(fieldReviewService.setWhatsappAlerts).toHaveBeenCalledTimes(1);
  await act(async () => finish({ enabled: true, available: true }));
  expect(toggle()).toBeChecked();
});

it('requires a reload after an uncertain save, then shows the actual persisted value', async () => {
  fieldReviewService.setWhatsappAlerts.mockImplementation(async enabled => {
    stored = enabled;
    throw new Error('response lost after commit');
  });
  render(<QaWhatsAppAlerts />);
  await waitFor(() => expect(toggle()).toBeEnabled());
  fireEvent.click(toggle());
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not confirm the change');
  expect(toggle()).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Reload setting' }));
  await waitFor(() => expect(toggle()).toBeEnabled());
  expect(toggle()).toBeChecked();
  expect(fieldReviewService.setWhatsappAlerts).toHaveBeenCalledTimes(1);
});

it('explains a read failure and offers a reload without guessing the saved setting', async () => {
  fieldReviewService.whatsappAlerts.mockRejectedValueOnce(new Error('unavailable'));
  render(<QaWhatsAppAlerts />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load WhatsApp alerts');
  expect(toggle()).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Reload setting' }));
  await waitFor(() => expect(toggle()).toBeEnabled());
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('does not offer enabling alerts before the service is available', async () => {
  fieldReviewService.whatsappAlerts.mockResolvedValue({ enabled: false, available: false });
  render(<QaWhatsAppAlerts />);
  await screen.findByText('WhatsApp alerts are not available yet.');
  expect(toggle()).toBeDisabled();
  fireEvent.click(toggle());
  expect(fieldReviewService.setWhatsappAlerts).not.toHaveBeenCalled();
});

it('still allows an admin to turn off a saved preference while the service is unavailable', async () => {
  fieldReviewService.whatsappAlerts.mockResolvedValue({ enabled: true, available: false });
  fieldReviewService.setWhatsappAlerts.mockResolvedValue({ enabled: false, available: false });
  render(<QaWhatsAppAlerts />);
  await waitFor(() => expect(toggle()).toBeEnabled());
  expect(toggle()).toBeChecked();
  fireEvent.click(toggle());
  await waitFor(() => expect(toggle()).not.toBeChecked());
  expect(fieldReviewService.setWhatsappAlerts).toHaveBeenCalledWith(false, expect.any(AbortSignal));
});

it('aborts pending setting operations when the admin panel is removed', async () => {
  let finish;
  fieldReviewService.setWhatsappAlerts.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const view = render(<QaWhatsAppAlerts />);
  await waitFor(() => expect(toggle()).toBeEnabled());
  fireEvent.click(toggle());
  const signal = fieldReviewService.setWhatsappAlerts.mock.calls[0][1];
  view.unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => finish({ enabled: true, available: true }));
});

it('refreshes another admin’s saved preference when returning to the tab', async () => {
  render(<QaWhatsAppAlerts />);
  await waitFor(() => expect(toggle()).toBeEnabled());
  expect(toggle()).not.toBeChecked();
  stored = true;
  fireEvent.focus(window);
  await waitFor(() => expect(toggle()).toBeChecked());
});

it('does not abort an in-flight change when the window regains focus', async () => {
  let finish;
  fieldReviewService.setWhatsappAlerts.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  render(<QaWhatsAppAlerts />);
  await waitFor(() => expect(toggle()).toBeEnabled());
  fireEvent.click(toggle());
  const signal = fieldReviewService.setWhatsappAlerts.mock.calls[0][1];
  fireEvent.focus(window);
  expect(signal.aborted).toBe(false);
  await act(async () => finish({ enabled: true, available: true }));
  expect(toggle()).toBeChecked();
});
