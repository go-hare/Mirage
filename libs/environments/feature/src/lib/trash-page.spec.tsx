import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useEnvironmentStore } from '@mirage/environments-data-access';
import { TrashPage } from './trash-page';

describe('TrashPage', () => {
  afterEach(() => {
    useEnvironmentStore.getState().resetEnvironmentStore();
  });

  it('renders deleted profiles from the store', () => {
    useEnvironmentStore.setState({
      trashLoading: false,
      trashCount: 1,
      trashEnvironments: [
        {
          id: 'del-1',
          name: 'Old Profile',
          groupName: '默认分组',
          notes: '',
          dataDir: '/tmp/del-1',
          tags: [],
          createdAt: '2026-01-01',
          lastUsed: '2026-01-01',
          deletedAt: '2026-01-02',
          isRunning: false,
        },
      ],
    });

    render(<TrashPage />);
    expect(screen.getByText('Old Profile')).toBeInTheDocument();
  });
});
