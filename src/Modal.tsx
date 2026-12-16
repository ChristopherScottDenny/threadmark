import { useLayoutEffect, useRef, type ComponentProps } from 'react'

export function Modal(props: ComponentProps<'dialog'>) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog {...props} ref={ref} />
}
