import { Modal } from './Modal';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  isBusy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  isBusy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      title={title}
      subtitle={destructive ? 'DESTRUCTIVE ACTION' : 'CONFIRMATION'}
      onClose={onCancel}
      maxWidthClass="max-w-md"
    >
      <p className="text-sm text-[#A1A1A1]">{message}</p>
      <div className="mt-6 flex justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={isBusy}
          className="min-h-[44px] border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-white hover:border-[#A1A1A1] disabled:opacity-50"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={isBusy}
          className={`min-h-[44px] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white disabled:opacity-50 ${
            destructive
              ? 'bg-[#DC2626] hover:bg-[#DC2626]/90'
              : 'bg-[#FF6600] hover:bg-[#FF6600]/90'
          }`}
        >
          {isBusy ? 'WORKING...' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
