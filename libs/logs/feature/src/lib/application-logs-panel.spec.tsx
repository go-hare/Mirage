import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLogStore } from '@mirage/logs-data-access';
import { ApplicationLogsPanel } from './application-logs-panel';

describe('ApplicationLogsPanel', () => {
  afterEach(() => {
    window.localStorage.clear();
    useLogStore.getState().resetLogStore();
  });

  it('switches between audit and live traffic tabs and toggles modal mode', () => {
    render(
      <ApplicationLogsPanel
        open
        height={220}
        onHeightChange={vi.fn()}
        onClose={vi.fn()}
        proxies={[]}
        target={{
          kind: 'none',
          label: '未选择代理',
          emptyMessage: '请选择一个代理',
        }}
      />
    );

    const trafficTab = screen.getByRole('tab', { name: /Traffic|实时流量/i });
    fireEvent.click(trafficTab);
    expect(useLogStore.getState().activeTab).toBe('traffic');
    expect(screen.getByText('请选择一个代理')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Expand to modal|弹出为窗口/i })
    );
    expect(useLogStore.getState().displayMode).toBe('modal');
  });
});
