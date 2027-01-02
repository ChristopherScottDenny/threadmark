import { Plugin } from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'

export const typewriter = $prose(
  () =>
    new Plugin({
      view(view) {
        const main = view.dom.closest('main')
        if (!main) return {}
        let frame = 0
        let dragging = false
        function cancel() {
          cancelAnimationFrame(frame)
        }
        function center() {
          cancel()
          if (!main?.hasAttribute('data-typewriter')) return
          frame = requestAnimationFrame(() => {
            const { selection } = view.state
            if (dragging || view.composing || !selection.empty || !view.dom.getClientRects().length) return
            const { top, bottom } = view.coordsAtPos(selection.head)
            const delta = (top + bottom - main.clientHeight) / 2 - main.getBoundingClientRect().top
            if (Math.abs(delta) > 1) main.scrollTop += delta
          })
        }
        function down() {
          dragging = true
          cancel()
        }
        function up() {
          if (!dragging) return
          dragging = false
          center()
        }
        const resize = new ResizeObserver(center)
        resize.observe(main)
        const mode = new MutationObserver(center)
        mode.observe(main, { attributes: true, attributeFilter: ['data-typewriter'] })
        view.dom.addEventListener('pointerdown', down)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
        view.dom.addEventListener('compositionend', center)
        main.addEventListener('wheel', cancel)
        return {
          update(view, prev) {
            if (!prev.selection.eq(view.state.selection) || prev.doc !== view.state.doc) center()
          },
          destroy() {
            cancel()
            resize.disconnect()
            mode.disconnect()
            view.dom.removeEventListener('pointerdown', down)
            window.removeEventListener('pointerup', up)
            window.removeEventListener('pointercancel', up)
            view.dom.removeEventListener('compositionend', center)
            main.removeEventListener('wheel', cancel)
          },
        }
      },
    }),
)
