import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppModal } from './app-modal';

describe('AppModal', () => {
  it('renders title, body, and footer when open', () => {
    render(
      <AppModal
        isOpen
        onOpenChange={vi.fn()}
        title="新建环境"
        description="配置独立的隔离环境"
        footer={<button type="button">确定</button>}
      >
        <div>表单内容</div>
      </AppModal>
    );
    expect(screen.getByText('新建环境')).toBeTruthy();
    expect(screen.getByText('配置独立的隔离环境')).toBeTruthy();
    expect(screen.getByText('表单内容')).toBeTruthy();
    expect(screen.getByText('确定')).toBeTruthy();
  });
});
