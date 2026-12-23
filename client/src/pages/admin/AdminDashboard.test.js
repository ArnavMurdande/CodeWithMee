import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthContext } from '../../context/AuthContext';
import axios from '../../lib/api';
import AdminDashboard from './AdminDashboard';

vi.mock('../../lib/api', () => ({
  apiProblemCode: (error) => error?.response?.data?.error?.code || 'unknown',
  assetUrl: (url) => url,
  default: {
    delete: vi.fn(),
    get: vi.fn(),
    patch: vi.fn(),
    post: vi.fn(),
  },
}));

describe('AdminDashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Providers, Users, and Audit tabs for Superadmin', async () => {
    axios.get.mockImplementation((url) => {
      if (url.includes('provider-verifications?status=pending_review')) {
        return Promise.resolve({ data: { reviews: [] } });
      }
      if (url.includes('provider-verifications?status=approved')) {
        return Promise.resolve({ data: { reviews: [] } });
      }
      if (url.includes('admin/users')) {
        return Promise.resolve({
          data: {
            users: [
              {
                authorityRevision: 1,
                displayName: 'Admin User',
                email: 'admin@example.com',
                emailVerified: true,
                id: 'admin-1',
                platformRole: 'superadmin',
                status: 'active',
                username: 'admin',
              },
            ],
          },
        });
      }
      if (url.includes('admin/audit-events')) {
        return Promise.resolve({ data: { events: [] } });
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });

    render(
      <MemoryRouter>
        <AuthContext.Provider
          value={{
            isAuthenticated: true,
            user: { id: 'admin-1', platformRole: 'superadmin' },
          }}
        >
          <AdminDashboard />
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Providers' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Users' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Audit' })).toBeInTheDocument();
    });
  });

  it('hides Providers tab for Moderator and displays protected badge on superadmin rows', async () => {
    axios.get.mockImplementation((url) => {
      if (url.includes('admin/users')) {
        return Promise.resolve({
          data: {
            users: [
              {
                authorityRevision: 1,
                displayName: 'Super Admin',
                email: 'super@example.com',
                emailVerified: true,
                id: 'super-1',
                platformRole: 'superadmin',
                status: 'active',
                username: 'superadmin',
              },
              {
                authorityRevision: 1,
                displayName: 'Target Learner',
                email: 'learner@example.com',
                emailVerified: true,
                id: 'learner-1',
                platformRole: 'learner',
                status: 'active',
                username: 'learner',
              },
            ],
          },
        });
      }
      if (url.includes('admin/audit-events')) {
        return Promise.resolve({ data: { events: [] } });
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });

    render(
      <MemoryRouter>
        <AuthContext.Provider
          value={{
            isAuthenticated: true,
            user: { id: 'mod-1', platformRole: 'moderator' },
          }}
        >
          <AdminDashboard />
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      // Providers tab must NOT be rendered for moderator
      expect(screen.queryByRole('button', { name: 'Providers' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Users' })).toBeInTheDocument();
      expect(screen.getByText('Super Admin')).toBeInTheDocument();
      expect(screen.getByText('Target Learner')).toBeInTheDocument();
    });

    // Superadmin row shows protected account indicator
    expect(screen.getByText('Protected account')).toBeInTheDocument();
  });

  it('opens suspension modal, displays duration options, and submits temporary suspension', async () => {
    const user = userEvent.setup();
    axios.get.mockImplementation((url) => {
      if (url.includes('provider-verifications')) {
        return Promise.resolve({ data: { reviews: [] } });
      }
      if (url.includes('admin/users')) {
        return Promise.resolve({
          data: {
            users: [
              {
                authorityRevision: 1,
                displayName: 'Admin User',
                email: 'admin@example.com',
                emailVerified: true,
                id: 'admin-1',
                platformRole: 'superadmin',
                status: 'active',
                username: 'admin',
              },
              {
                authorityRevision: 1,
                displayName: 'Bad Actor',
                email: 'bad@example.com',
                emailVerified: true,
                id: 'bad-1',
                platformRole: 'learner',
                status: 'active',
                username: 'badactor',
              },
            ],
          },
        });
      }
      if (url.includes('admin/audit-events')) {
        return Promise.resolve({ data: { events: [] } });
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });

    axios.patch.mockResolvedValue({
      data: {
        auditEvent: {
          action: 'account_status_changed',
          actorUserId: 'admin-1',
          id: 'evt-1',
          occurredAt: new Date().toISOString(),
          reason: 'Temporary suspension for spamming the platform discussion',
          targetUserId: 'bad-1',
        },
        user: {
          authorityRevision: 2,
          displayName: 'Bad Actor',
          email: 'bad@example.com',
          emailVerified: true,
          id: 'bad-1',
          platformRole: 'learner',
          status: 'suspended',
          suspendedAt: new Date().toISOString(),
          suspensionExpiresAt: new Date(Date.now() + 86400000 * 7).toISOString(),
          username: 'badactor',
        },
      },
    });

    render(
      <MemoryRouter>
        <AuthContext.Provider
          value={{
            isAuthenticated: true,
            user: { id: 'admin-1', platformRole: 'superadmin' },
          }}
        >
          <AdminDashboard />
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Users' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Users' }));

    const suspendBtn = screen.getByRole('button', { name: 'Suspend' });
    await user.click(suspendBtn);

    // Modal dialog should open
    expect(screen.getByRole('dialog', { name: 'Temporary User Suspension' })).toBeInTheDocument();
    expect(screen.getByText(/Temporarily suspend/)).toBeInTheDocument();

    // Type audit reason >= 12 chars
    const reasonInput = screen.getByPlaceholderText(
      /Explain why this temporary suspension is required/,
    );
    await user.type(reasonInput, 'Temporary suspension for spamming the platform discussion');

    const submitBtn = screen.getByRole('button', { name: 'Suspend Account' });
    await user.click(submitBtn);

    await waitFor(() => {
      expect(axios.patch).toHaveBeenCalledWith(
        '/api/v1/admin/users/bad-1/status',
        expect.objectContaining({
          durationDays: 1,
          reason: 'Temporary suspension for spamming the platform discussion',
          revision: 1,
          status: 'suspended',
        }),
      );
    });
  });
});
