import { AlertTriangle } from 'lucide-react'
import { resolveConfirm, useStore } from '../store'
import { Button, Modal } from './ui'

export default function ConfirmDialog() {
  const dialog = useStore((state) => state.confirmDialog)
  if (!dialog) return null

  return (
    <Modal
      title={dialog.title}
      onClose={() => resolveConfirm(false)}
      width={480}
      footer={
        <>
          <Button variant="ghost" onClick={() => resolveConfirm(false)}>
            Cancel
          </Button>
          <Button variant={dialog.danger ? 'danger' : 'primary'} onClick={() => resolveConfirm(true)} autoFocus>
            {dialog.confirmLabel ?? 'Confirm'}
          </Button>
        </>
      }
    >
      <div className="confirm-body">
        {dialog.danger ? (
          <div className="confirm-icon">
            <AlertTriangle size={22} />
          </div>
        ) : null}
        <p>{dialog.message}</p>
      </div>
    </Modal>
  )
}
