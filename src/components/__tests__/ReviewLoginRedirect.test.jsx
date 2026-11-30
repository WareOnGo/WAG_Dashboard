import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import AuthContext from '../../contexts/AuthContext';
import ProtectedRoute from '../ProtectedRoute';
import AuthCallback from '../AuthCallback';
import { rememberReviewLink, takeReviewLink } from '../../utils/reviewLoginRedirect';

const id = '48210000-1111-4222-8333-444444444444';
const link = '/field-reviews?review=' + id;
const Destination = () => <p>{useLocation().pathname + useLocation().search}</p>;
beforeEach(() => { sessionStorage.clear(); });

it('preserves an assigned review when a signed-out employee opens the WhatsApp link', async () => {
  const refreshToken = vi.fn().mockResolvedValue(false);
  render(<MemoryRouter initialEntries={[link]}><AuthContext.Provider value={{
    isAuthenticated: false, isLoading: false, refreshToken
  }}><Routes>
    <Route path="/field-reviews" element={<ProtectedRoute><p>Private review</p></ProtectedRoute>} />
    <Route path="/" element={<p>Sign in</p>} />
  </Routes></AuthContext.Provider></MemoryRouter>);
  await screen.findByText('Sign in');
  expect(screen.queryByText('Private review')).not.toBeInTheDocument();
  expect(takeReviewLink()).toBe(link);
  expect(takeReviewLink()).toBe('/dashboard');
});

it('returns to the assigned review after successful OAuth sign-in', async () => {
  rememberReviewLink('/field-reviews', '?review=' + id);
  const setAuthenticated = vi.fn();
  const query = new URLSearchParams({ token: 'fixture-token', user: JSON.stringify({ email: 'employee@example.test' }) });
  render(<MemoryRouter initialEntries={['/auth/callback?' + query]}><AuthContext.Provider value={{ setAuthenticated }}><Routes>
    <Route path="/auth/callback" element={<AuthCallback />} />
    <Route path="/field-reviews" element={<Destination />} />
  </Routes></AuthContext.Provider></MemoryRouter>);
  await screen.findByText(link);
  expect(setAuthenticated).toHaveBeenCalledWith({ email: 'employee@example.test' }, 'fixture-token');
  expect(takeReviewLink()).toBe('/dashboard');
});

it('keeps the review open if token refresh succeeds', async () => {
  const refreshToken = vi.fn().mockResolvedValue(true);
  const tree = authenticated => <MemoryRouter initialEntries={[link]}><AuthContext.Provider value={{
    isAuthenticated: authenticated, isLoading: false, refreshToken
  }}><ProtectedRoute><Destination /></ProtectedRoute></AuthContext.Provider></MemoryRouter>;
  const view = render(tree(false));
  await waitFor(() => expect(refreshToken).toHaveBeenCalled());
  view.rerender(tree(true));
  expect(await screen.findByText(link)).toBeInTheDocument();
  expect(takeReviewLink()).toBe('/dashboard');
});

it('accepts only a review UUID, so stored content cannot redirect outside the dashboard', () => {
  rememberReviewLink('/field-reviews', '?review=https://attacker.invalid');
  expect(takeReviewLink()).toBe('/dashboard');
  sessionStorage.setItem('qa_review_after_login', '//attacker.invalid');
  expect(takeReviewLink()).toBe('/dashboard');
  rememberReviewLink('/auth/callback', '?review=' + id);
  expect(takeReviewLink()).toBe('/dashboard');
});
