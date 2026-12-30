import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppSelect } from './app-select';

describe('AppSelect', () => {
  const options = [
    { value: 'proxy', label: '跟随代理（按出口 IP 自动匹配）' },
    { value: 'system', label: '跟随系统' },
    { value: 'custom', label: '自定义' },
  ];

  it('renders selected label and triggers onChange when choosing an option', async () => {
    const onChange = vi.fn();
    render(
      <AppSelect
        ariaLabel="语言"
        value="proxy"
        options={options}
        onChange={onChange}
      />
    );

    const trigger = screen.getByRole('button', { name: /语言/ });
    expect(trigger.textContent).toContain('跟随代理（按出口 IP 自动匹配）');

    fireEvent.click(trigger);
    const option = await screen.findByRole('option', { name: '跟随系统' });
    fireEvent.click(option);

    expect(onChange).toHaveBeenCalledWith('system');
  });
});
