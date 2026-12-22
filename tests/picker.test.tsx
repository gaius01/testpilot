import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/ui/App';
import { StoreProvider } from '../src/ui/store';
import { sampleData } from '../src/data/sample';
import { saveProject } from '../src/store/operations';
import { initials, tileGradient } from '../src/ui/ProjectPicker';
import type { AppData } from '../src/domain/types';

const withSecond = (): AppData => {
  const r = saveProject(sampleData(), { name: 'Mobile App', qaEngineer: 'Ama', modules: [] });
  if (!r.ok) throw new Error('setup');
  return r.data;
};

function renderSignedIn(data: AppData) {
  window.history.replaceState(null, '', '#/overview');
  const user = userEvent.setup();
  render(<StoreProvider initialData={data} account={{ kind: 'demo', exit: () => undefined }}><App /></StoreProvider>);
  return user;
}

describe('Project picker', () => {
  beforeEach(() => localStorage.clear());

  it('starts on a tile per project plus Add project, and opens the chosen one', async () => {
    const user = renderSignedIn(withSecond());
    expect(screen.getByRole('heading', { name: 'Which project are you testing?' })).toBeInTheDocument();
    const grid = screen.getByRole('list', { name: 'Projects' });
    const tiles = within(grid).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(tiles).toEqual(['Open Mobile App', 'Open ShopEase Web Store – Release 2.4', expect.stringContaining('Add project')]);
    expect(within(grid).getByRole('button', { name: /ShopEase/ })).toHaveTextContent('24 test cases · 6 open bugs');

    await user.click(within(grid).getByRole('button', { name: 'Open Mobile App' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Mobile App');
    expect(screen.getByLabelText('Current project')).toHaveTextContent('Mobile App');
    expect(screen.queryByRole('combobox', { name: 'Current project' })).not.toBeInTheDocument();

    // The TestPilot logo is the way home.
    expect(screen.queryByRole('button', { name: /New project|All projects/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'TestPilot home' }));
    await user.click(screen.getByRole('button', { name: /ShopEase/ }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('ShopEase');
  });

  it('adds a project from the picker and goes straight into it', async () => {
    const user = renderSignedIn(sampleData());
    await user.click(screen.getByRole('button', { name: /Add project/ }));
    const form = screen.getByRole('dialog', { name: 'New test project' });
    await user.type(within(form).getByLabelText(/Project name/), 'Payments Revamp');
    await user.type(within(form).getByLabelText(/QA engineer/), 'Kofi');
    await user.click(within(form).getByRole('button', { name: 'Create project' }));
    expect(screen.queryByRole('list', { name: 'Projects' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Payments Revamp');
  });

  it('cancelling Add project stays on the picker', async () => {
    const user = renderSignedIn(sampleData());
    await user.click(screen.getByRole('button', { name: /Add project/ }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('list', { name: 'Projects' })).toBeInTheDocument();
  });

  it('tiles get initials and a stable colour', () => {
    expect(initials('ShopEase Web Store – Release 2.4')).toBe('SW');
    expect(initials('payments')).toBe('PA');
    expect(initials('  ')).toBe('?');
    expect(tileGradient('abc')).toBe(tileGradient('abc'));
  });
});
