import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './confirm-dialog';

describe('ConfirmDialog', () => {
  it('invokes onConfirm when confirm button is clicked', () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        isOpen
        onOpenChange={vi.fn()}
        title="确认删除"
        description="此操作将把环境移至回收站。"
        confirmLabel="移入回收站"
        destructive
        onConfirm={onConfirm}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: '移入回收站' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
