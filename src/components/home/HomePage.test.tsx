import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import HomePage, { type HomePageProps } from './HomePage';
import { allPlans, jsonError, mockApi, plan } from '../../test-utils';

const PLANS_ROUTE = 'GET /api/billing/plans';

/** Renders the page and lets the plans request finish, so later assertions see the settled page. */
async function renderHome(props: HomePageProps = {}, plansResponse: unknown = allPlans()) {
  const api = mockApi({ [PLANS_ROUTE]: plansResponse });
  render(<HomePage {...props} />);
  await waitFor(() => expect(api.calls.some((c) => c.path === '/api/billing/plans')).toBe(true));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return api;
}

const planCard = (name: string) => screen.getByRole('article', { name });

describe('HomePage', () => {
  it('has exactly one "Log in with Instagram" link, in the nav', async () => {
    await renderHome();
    const login = screen.getByRole('link', { name: 'Log in with Instagram' });
    expect(login).toHaveAttribute('href', '/auth/instagram');
    expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Log in with Instagram' })).toBe(login);

    // The other ways in have their own names, so the login link stays unique
    const startFree = screen.getAllByRole('link', { name: 'Start free' });
    expect(startFree.length).toBeGreaterThanOrEqual(2);
    startFree.forEach((link) => expect(link).toHaveAttribute('href', '/auth/instagram'));
    expect(screen.getByRole('link', { name: 'Start with Pro' })).toHaveAttribute('href', '/auth/instagram');
    expect(screen.getByRole('link', { name: 'Start with Business' })).toHaveAttribute('href', '/auth/instagram');
    expect(screen.queryByRole('link', { name: 'Open dashboard' })).not.toBeInTheDocument();
    expect(screen.getByText('Free plan, no card needed')).toBeInTheDocument();
  });

  it('links the nav to the page sections', async () => {
    await renderHome();
    for (const [name, id] of [
      ['Features', 'features'],
      ['Pricing', 'pricing'],
      ['FAQ', 'faq'],
    ]) {
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', `#${id}`);
      expect(document.getElementById(id)).not.toBeNull();
    }
    expect(screen.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('link', { name: 'Terms of service' })).toHaveAttribute('href', '/terms');
    expect(screen.getByText('© 2026 StillTyping')).toBeInTheDocument();
  });

  it('switches prices from monthly to yearly', async () => {
    await renderHome();
    const monthly = screen.getByRole('button', { name: 'Monthly' });
    const yearly = screen.getByRole('button', { name: 'Yearly' });
    expect(monthly).toHaveAttribute('aria-pressed', 'true');
    expect(yearly).toHaveAttribute('aria-pressed', 'false');
    expect(within(planCard('Pro')).getByText('₹499')).toBeInTheDocument();
    expect(within(planCard('Business')).getByText('₹1,499')).toBeInTheDocument();
    expect(screen.queryByText('₹4,990')).not.toBeInTheDocument();

    await userEvent.click(yearly);

    expect(yearly).toHaveAttribute('aria-pressed', 'true');
    expect(monthly).toHaveAttribute('aria-pressed', 'false');
    expect(within(planCard('Pro')).getByText('₹4,990')).toBeInTheDocument();
    expect(within(planCard('Pro')).getByText('₹998 less than paying monthly')).toBeInTheDocument();
    expect(within(planCard('Business')).getByText('₹14,990')).toBeInTheDocument();
    expect(within(planCard('Free')).getByText('₹0')).toBeInTheDocument();
    expect(screen.queryByText('₹499')).not.toBeInTheDocument();

    await userEvent.click(monthly);
    expect(within(planCard('Pro')).getByText('₹499')).toBeInTheDocument();
  });

  it('shows the plans the API returns', async () => {
    mockApi({ [PLANS_ROUTE]: [plan('business'), { ...plan('pro'), price_inr: 549 }, plan('free')] });
    render(<HomePage />);
    expect(await within(planCard('Pro')).findByText('₹549')).toBeInTheDocument();
    // Always Free, Pro, Business, whatever order the API uses
    expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-labelledby'))).toEqual([
      'home-plan-free',
      'home-plan-pro',
      'home-plan-business',
    ]);
  });

  it('falls back to the static plans when the API fails', async () => {
    await renderHome({}, jsonError(500, 'boom'));
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(within(planCard('Free')).getByText('₹0')).toBeInTheDocument();
    expect(within(planCard('Pro')).getByText('₹499')).toBeInTheDocument();
    expect(within(planCard('Business')).getByText('₹1,499')).toBeInTheDocument();
    expect(within(planCard('Free')).getByText('StillTyping footer on DMs')).toBeInTheDocument();
  });

  it('falls back to the static plans when the network is down', async () => {
    await renderHome({}, () => {
      throw new TypeError('Failed to fetch');
    });
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(within(planCard('Pro')).getByText('₹499')).toBeInTheDocument();
  });

  it('shows the full comparison table', async () => {
    await renderHome();
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Feature',
      'Free',
      'Pro',
      'Business',
    ]);
    const csv = within(table).getByRole('rowheader', { name: 'CSV export of activity and contacts' }).closest('tr')!;
    expect(within(csv).getAllByText('Not included')).toHaveLength(2);
    expect(within(csv).getAllByText('Included')).toHaveLength(1);
    const replies = within(table).getByRole('rowheader', { name: 'Public replies under the comment' }).closest('tr')!;
    expect(within(replies).getByText('3 versions')).toBeInTheDocument();
    expect(within(replies).getByText('10 versions')).toBeInTheDocument();
  });

  it('offers the dashboard instead of logging in when logged in', async () => {
    await renderHome({ loggedIn: true });
    expect(screen.queryByRole('link', { name: 'Log in with Instagram' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Open dashboard' })).toHaveAttribute(
      'href',
      '/app',
    );
    const hero = screen.getByRole('heading', { level: 1 }).closest('section')!;
    expect(within(hero).getByRole('link', { name: 'Open dashboard' })).toHaveAttribute('href', '/app');
    screen.getAllByRole('link', { name: 'Open dashboard' }).forEach((link) => expect(link).toHaveAttribute('href', '/app'));
    expect(screen.queryByText('Free plan, no card needed')).not.toBeInTheDocument();
  });

  it('describes the decorative phone in text', async () => {
    await renderHome();
    const figure = screen.getByRole('figure');
    expect(figure.querySelector('.home-phone')).toHaveAttribute('aria-hidden', 'true');
    expect(within(figure).getByText(/priya\.makes comments “link pls 🙏”/)).toBeInTheDocument();
  });

  it('answers the common questions', async () => {
    await renderHome();
    for (const question of [
      'Do I need a Business or Creator account?',
      'Will Instagram block my account?',
      'What happens when I hit my monthly DM limit?',
      'Can I change plans later?',
      'Do keywords work in Tamil or Hindi?',
      'What is the footer on Free DMs?',
    ]) {
      expect(screen.getByText(question).tagName).toBe('SUMMARY');
    }
  });
});
