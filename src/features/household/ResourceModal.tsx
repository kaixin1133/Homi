import { Modal, type ModalProps } from '../../components/ui'
import { useResourceIdentity } from './resource-identity'

/** Developer 04's modal layout, with asynchronous server feedback. */
export function ResourceModal(props: ModalProps) {
  const { pending, error } = useResourceIdentity()
  return <Modal {...props} confirmLoading={pending || props.confirmLoading} onClose={() => { if (!pending) props.onClose() }}>
    {props.children}
    {error && <p role="alert" className="mt-3 rounded-control bg-red-50 p-3 text-sm text-red-700">{error}</p>}
  </Modal>
}
