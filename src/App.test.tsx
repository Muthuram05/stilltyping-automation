import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { activity, adminReport, analytics, contact, jsonError, loggedInApi, me, mockApi, plan, rule, usage } from './test-utils';

describe('logged out', () => {
  it('shows the Instagram login button', async () => {
    mockApi({ 'GET /api/me': jsonError(401, 'Not logged in') });
    render(<App />);
    const button = await screen.findByRole('link', { name: 'Log in with Instagram' });
    expect(button).toHaveAttribute('href', '/auth/instagram');
  });

  it('shows login errors passed back from the OAuth callback', async () => {
    window.history.replaceState(null, '', '/?error=Instagram%20login%20failed');
    mockApi({ 'GET /api/me': jsonError(401, 'Not logged in') });
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Instagram login failed');
    expect(window.location.search).toBe('');
  });

  it('explains when the server is unreachable', async () => {
    mockApi({ 'GET /api/me': jsonError(500, 'boom') });
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server: boom');
  });

  it('renders the legal pages', () => {
    window.history.replaceState(null, '', '/deletion?code=abc123');
    const { unmount } = render(<App />);
    expect(screen.getByRole('heading', { name: 'Your data has been deleted' })).toBeInTheDocument();
    expect(screen.getByText('abc123')).toBeInTheDocument();
    unmount();
    window.history.replaceState(null, '', '/privacy');
    const privacy = render(<App />);
    expect(screen.getByRole('heading', { name: 'Privacy policy' })).toBeInTheDocument();
    privacy.unmount();
    window.history.replaceState(null, '', '/terms');
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Terms of service' })).toBeInTheDocument();
  });
});

function at(path: string) {
  window.history.replaceState(null, '', path);
}

beforeEach(() => at('/'));

describe('overview', () => {
  it('shows account, stats, chart and activity', async () => {
    loggedInApi();
    render(<App />);
    expect(await screen.findByText('@creator')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Welcome back, Creator' })).toBeInTheDocument();
    const stats = screen.getByLabelText('Stats');
    expect(within(stats).getByText('42')).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: /DMs per day/ })).toBeInTheDocument();
    expect(await screen.findByText('@fan_01')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  });

  it('shows a getting-started checklist until the first DM', async () => {
    loggedInApi({ 'GET /api/me': me({ stats: { total_sent: 0, sent_7d: 0, failed_7d: 0 } }), 'GET /api/rules': [] });
    render(<App />);
    const list = await screen.findByLabelText('Getting started');
    expect(within(list).getByRole('link', { name: 'Create your first automation' })).toHaveAttribute('href', '/app/automations');
  });

  it('refreshes activity and stats', async () => {
    const api = loggedInApi();
    render(<App />);
    await screen.findByText('@fan_01');
    api.routes['GET /api/activity'] = [activity({ id: 2, username: 'new_fan', status: 'failed', error: 'Outside window' })];
    api.routes['GET /api/me'] = me({ stats: { total_sent: 43, sent_7d: 8, failed_7d: 2 } });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('@new_fan')).toBeInTheDocument();
    expect(screen.getByText('Outside window')).toBeInTheDocument();
    expect(within(screen.getByLabelText('Stats')).getByText('43')).toBeInTheDocument();
  });

  it('locks click numbers on Free', async () => {
    loggedInApi();
    render(<App />);
    expect(await screen.findByText('Clicks are counted on Pro.')).toBeInTheDocument();
  });
});

describe('shell', () => {
  it('moves between pages from the sidebar', async () => {
    loggedInApi();
    render(<App />);
    await screen.findByText('@creator');
    await userEvent.click(screen.getByRole('link', { name: 'Automations' }));
    expect(await screen.findByRole('heading', { name: 'Automations', level: 1 })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/app/automations');
    await userEvent.click(screen.getByRole('link', { name: 'Contacts' }));
    expect(await screen.findByRole('heading', { name: 'Contacts', level: 1 })).toBeInTheDocument();
  });

  it('logs out', async () => {
    const api = loggedInApi({ 'POST /auth/logout': undefined });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('link', { name: 'Log in with Instagram' })).toBeInTheDocument();
    expect(api.calls.some((c) => c.method === 'POST' && c.path === '/auth/logout')).toBe(true);
  });

  it('warns when comment events are not enabled and lets the user retry', async () => {
    loggedInApi({
      'GET /api/me': me({ webhook_subscribed: false, webhook_error: 'Missing permission' }),
      'POST /api/account/resubscribe': me(),
    });
    render(<App />);
    expect(await screen.findByText(/Comment events aren't enabled/)).toBeInTheDocument();
    expect(screen.getByText('(Missing permission)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Enable now' }));
    await waitFor(() => expect(screen.queryByText(/Comment events aren't enabled/)).not.toBeInTheDocument());
  });

  it('warns when the Instagram token is about to expire', async () => {
    loggedInApi({ 'GET /api/me': me({ token_expires_at: new Date(Date.now() + 3 * 86_400_000 + 3600_000).toISOString() }) });
    render(<App />);
    expect(await screen.findByText(/expires in 3 day/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reconnect' })).toHaveAttribute('href', '/auth/instagram');
  });

  it('warns when the monthly DM limit is used up', async () => {
    loggedInApi({ 'GET /api/me': me({ usage: usage({ dms_this_month: 100 }) }) });
    render(<App />);
    expect(await screen.findByText(/used all 100 DMs on Free/)).toBeInTheDocument();
  });

  it('opens the home page for logged-in users at /home', async () => {
    at('/home');
    loggedInApi();
    render(<App />);
    expect((await screen.findAllByRole('link', { name: 'Open dashboard' }))[0]).toHaveAttribute('href', '/app');
  });
});

describe('automations page', () => {
  beforeEach(() => at('/app/automations'));

  it('lists automations and the reels to pick from', async () => {
    loggedInApi();
    render(<App />);
    const ruleItem = await screen.findByRole('listitem', { name: 'Free guide' });
    expect(within(ruleItem).getByText('link')).toBeInTheDocument();
    expect(within(ruleItem).getByText('12 DMs sent', { exact: false })).toBeInTheDocument();
    expect(await screen.findAllByRole('radio')).toHaveLength(3); // "All" + 2 reels
    expect(screen.getByText('1 of 1 automation on your Free plan.')).toBeInTheDocument();
  });

  it('fills the form from a template', async () => {
    loggedInApi();
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /Giveaway entry/ }));
    expect(screen.getByLabelText('Keywords')).toHaveValue('giveaway, enter, win');
    expect(screen.getByLabelText(/only once per person/)).toBeChecked();
  });

  it('duplicates an automation into the form', async () => {
    loggedInApi();
    render(<App />);
    const ruleItem = await screen.findByRole('listitem', { name: 'Free guide' });
    await userEvent.click(within(ruleItem).getByRole('button', { name: 'Duplicate' }));
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Free guide (copy)');
    expect(screen.getByLabelText('Keywords')).toHaveValue('link, guide');
  });

  it('shows a media loading error without breaking the page', async () => {
    loggedInApi({ 'GET /api/media': jsonError(502, 'Could not load your reels: Token expired') });
    render(<App />);
    expect(await screen.findByText('Could not load your reels: Token expired')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create automation' })).toBeEnabled();
  });

  it('shows clicks per automation on paid plans', async () => {
    loggedInApi({
      'GET /api/me': me({ plan: plan('pro'), usage: usage({ max_automations: 10, monthly_dm_limit: 2500 }) }),
      'GET /api/rules': [rule({ sent_count: 12, clicked_count: 3, track_links: true })],
    });
    render(<App />);
    const ruleItem = await screen.findByRole('listitem', { name: 'Free guide' });
    expect(within(ruleItem).getByText(/3 clicked \(25%\)/)).toBeInTheDocument();
  });
});

describe('analytics page', () => {
  beforeEach(() => at('/app/analytics'));

  it('shows totals, the daily chart, automations and keywords', async () => {
    loggedInApi({ 'GET /api/me': me({ plan: plan('pro') }) });
    render(<App />);
    const totals = await screen.findByLabelText('Totals');
    expect(await within(totals).findByText('40%')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /DMs per day/ })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Free guide' })).toBeInTheDocument();
    expect(screen.getByText(/Busiest around/)).toHaveTextContent('8 pm');
    await userEvent.click(screen.getByRole('button', { name: '7 days' }));
    expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('hides clicks on Free', async () => {
    loggedInApi({ 'GET /api/analytics?days=30': analytics(30, { clicks_available: false }) });
    render(<App />);
    expect(await screen.findByText('Clicks are counted on Pro.')).toBeInTheDocument();
  });
});

describe('contacts page', () => {
  beforeEach(() => at('/app/contacts'));

  it('lists people and searches them', async () => {
    const api = loggedInApi({ 'GET /api/contacts?q=ar': { total: 1, contacts: [contact({ username: 'arun' })] } });
    render(<App />);
    expect(await screen.findByRole('link', { name: /@fan_01/ })).toHaveAttribute('href', 'https://instagram.com/fan_01');
    expect(screen.getByRole('link', { name: 'Export CSV' })).toHaveAttribute('href', '/app/billing');
    await userEvent.type(screen.getByLabelText('Search contacts'), 'ar');
    expect(await screen.findByRole('link', { name: /@arun/ })).toBeInTheDocument();
    expect(api.calls.some((c) => c.path === '/api/contacts?q=ar')).toBe(true);
  });
});

describe('plans page', () => {
  beforeEach(() => at('/app/billing'));

  it('shows usage, prices, the comparison table and upgrades', async () => {
    const api = loggedInApi({
      'POST /api/billing/change': { plan: plan('pro'), usage: usage({ monthly_dm_limit: 2500 }), demo_billing: true },
    });
    render(<App />);
    const pro = await screen.findByRole('article', { name: 'Pro plan' });
    expect(within(pro).getByText('₹499')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Yearly, 2 months free' }));
    expect(within(pro).getByText('₹4,990')).toBeInTheDocument();
    expect(within(pro).getByText('Save ₹998 a year')).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: /CSV export/ })).toBeInTheDocument();

    api.routes['GET /api/me'] = me({ plan: plan('pro'), usage: usage({ monthly_dm_limit: 2500 }) });
    await userEvent.click(within(pro).getByRole('button', { name: 'Upgrade to Pro' }));
    expect(await screen.findByRole('status')).toHaveTextContent("You're on Pro now.");
    expect(api.calls.find((c) => c.path === '/api/billing/change')?.body).toEqual({ plan: 'pro', interval: 'yearly' });
    expect(await screen.findByText('Pro plan')).toBeInTheDocument();
  });
});

describe('settings page', () => {
  beforeEach(() => at('/app/settings'));

  it('deletes the account after confirmation', async () => {
    const api = loggedInApi({ 'DELETE /api/account': undefined });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<App />);
    const button = await screen.findByRole('button', { name: 'Delete my account & data' });
    await userEvent.click(button);
    expect(api.calls.some((c) => c.method === 'DELETE')).toBe(false);
    await userEvent.click(button);
    expect(await screen.findByRole('link', { name: 'Log in with Instagram' })).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledTimes(2);
  });
});

describe('super admin page', () => {
  it('shows every channel to StillTyping staff', async () => {
    at('/superadmin');
    loggedInApi({ 'GET /api/me': me({ is_super_admin: true }), 'GET /api/admin/report?days=30': adminReport() });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Super admin' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Super admin' })).toHaveAttribute('aria-current', 'page');
    const table = await screen.findByRole('table');
    for (const handle of ['@stilltyping.in', '@ramviswa05', '@curious.if']) {
      expect(within(table).getByText(handle)).toBeInTheDocument();
    }
    expect(within(table).getByText('Webhook off')).toBeInTheDocument();
    expect(within(table).getAllByText('Live')).toHaveLength(2);
    const kpis = screen.getByLabelText('All channels');
    expect(within(kpis).getByText('₹998')).toBeInTheDocument();
    expect(within(kpis).getByText('1 Free, 2 Pro, 0 Business')).toBeInTheDocument();
    expect(screen.getByText('@curious.if: comment events are off, so no DMs go out.')).toBeInTheDocument();
    expect(screen.getByText('on @curious.if')).toBeInTheDocument();
  });

  it('shows the Flagsmith flags and the footer experiment to staff', async () => {
    at('/superadmin');
    const flag = (name: string, title: string, extra = {}) => ({
      name,
      title,
      description: `${title}.`,
      kind: 'switch' as const,
      scope: 'account' as const,
      in_flagsmith: true,
      enabled: false,
      value: null,
      ...extra,
    });
    loggedInApi({
      'GET /api/me': me({ is_super_admin: true }),
      'GET /api/admin/report?days=30': adminReport(),
      'GET /api/admin/flags?days=30': {
        connected: true,
        mode: 'local',
        flags: [
          flag('pause_all_dms', 'Pause all DMs', { scope: 'environment', enabled: true }),
          flag('smart_match', 'Typo-tolerant keywords', { in_flagsmith: false }),
          flag('dm_footer_copy', 'DM footer copy', { kind: 'experiment', scope: 'commenter', enabled: true }),
        ],
        experiment: {
          flag: 'dm_footer_copy',
          range_days: 30,
          variants: [
            { variant: 'control', text: '⚡ Sent with StillTyping', dms: 40, people: 38, clicked: 2, click_rate: 0.05 },
            { variant: 'b', text: 'Try StillTyping free 👉', dms: 40, people: 39, clicked: 6, click_rate: 0.15 },
          ],
        },
      },
    });
    render(<App />);
    const flags = await screen.findByRole('region', { name: 'Feature flags' });
    expect(await within(flags).findByText('Pause all DMs')).toBeInTheDocument();
    expect(within(flags).getByText('On')).toBeInTheDocument();
    expect(within(flags).getByText('Default')).toBeInTheDocument();
    expect(within(flags).getByText('Running')).toBeInTheDocument();
    const experiment = screen.getByRole('region', { name: 'DM footer experiment' });
    expect(within(experiment).getByText('“Try StillTyping free 👉”')).toBeInTheDocument();
    expect(within(experiment).getByText('15%')).toBeInTheDocument();
    expect(within(experiment).getByText(/Variant b · 39 people · leading/)).toBeInTheDocument();
  });

  it('shows the Flagsmith dashboard notice on every page', async () => {
    at('/');
    loggedInApi({ 'GET /api/me': me({ notice: 'Instagram is slow today.' }) });
    render(<App />);
    expect(await screen.findByText('Instagram is slow today.')).toBeInTheDocument();
  });

  it('switches the date range', async () => {
    at('/super-admin');
    const { calls } = loggedInApi({
      'GET /api/me': me({ is_super_admin: true }),
      'GET /api/admin/report?days=30': adminReport(),
      'GET /api/admin/report?days=7': adminReport({ range_days: 7 }),
    });
    render(<App />);
    await screen.findByRole('table');
    await userEvent.click(screen.getByRole('button', { name: '7 days' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/api/admin/report?days=7')).toBe(true));
  });

  it('turns everyone else away and hides the menu item', async () => {
    at('/superadmin');
    loggedInApi({ 'GET /api/admin/report?days=30': jsonError(403, 'This page is for StillTyping staff.') });
    render(<App />);
    expect(await screen.findByText('This page is for StillTyping staff.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Overview' })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('link', { name: 'Super admin' })).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
