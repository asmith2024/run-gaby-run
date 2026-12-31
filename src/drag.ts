/** Movement before a press counts as a drag rather than a click. */
const DRAG_THRESHOLD = 5
/** How long to hold a row on a touch screen before it can be dragged, and how far a finger may wobble meanwhile. */
const HOLD_MS = 400
const HOLD_WOBBLE = 10
/** Dragging this close to the top or bottom of the screen scrolls the page. */
const SCROLL_ZONE = 70
const SCROLL_STEP = 8

/** Where an item dragged from `from` lands, given every row's original middle and the item's current one. */
export function dropIndex(middles: number[], from: number, middle: number): number {
  return middles.filter((other, i) => i !== from && (i < from ? other < middle : other <= middle)).length
}

/**
 * Lets a list row be dragged to a new place. On a touch screen it must be held first, so that
 * swiping the list still scrolls and tapping still clicks.
 */
export function makeDraggable(
  row: HTMLElement,
  { onStart, onEnd }: { onStart: () => void; onEnd: (from: number, to: number) => void },
): void {
  /** True from when a touch has been held long enough until the next press. */
  let held = false
  const preventWhenHeld = (event: Event) => {
    if (held && event.cancelable) event.preventDefault()
  }
  // Stop the page scrolling under a held row, and letting go from clicking it. Safari only
  // respects these if they were there before the touch began.
  row.addEventListener('touchmove', preventWhenHeld, { passive: false })
  row.addEventListener('touchend', preventWhenHeld, { passive: false })
  row.addEventListener('contextmenu', preventWhenHeld)

  row.addEventListener('pointerdown', (down) => {
    if (!down.isPrimary || down.button !== 0) return
    held = false
    const touch = down.pointerType !== 'mouse'

    const rows = [...row.parentElement!.children] as HTMLElement[]
    const from = rows.indexOf(row)
    const startY = down.clientY + scrollY
    let pointerY = down.clientY
    let to = from
    let dragging = false
    let frame = 0
    // Page positions, measured before anything moves.
    let tops: number[] = []
    let heights: number[] = []
    const listeners = new AbortController()
    const { signal } = listeners

    const update = () => {
      const last = rows.length - 1
      const lowest = tops[last] + heights[last] - heights[from]
      const top = Math.max(tops[0], Math.min(tops[from] + pointerY + scrollY - startY, lowest))
      to = dropIndex(tops.map((t, i) => t + heights[i] / 2), from, top + heights[from] / 2)
      const space = heights[from] + parseFloat(getComputedStyle(row).marginBottom)
      rows.forEach((other, i) => {
        const shift = i > from && i <= to ? -space : i < from && i >= to ? space : 0
        other.style.transform = `translateY(${other === row ? top - tops[from] : shift}px)`
      })
    }

    const tick = () => {
      if (pointerY < SCROLL_ZONE) scrollBy(0, -SCROLL_STEP)
      else if (pointerY > innerHeight - SCROLL_ZONE) scrollBy(0, SCROLL_STEP)
      update()
      frame = requestAnimationFrame(tick)
    }

    const finish = (target: number) => {
      clearTimeout(holdTimer)
      listeners.abort()
      if (!dragging) return
      cancelAnimationFrame(frame)
      row.classList.remove('dragging')
      for (const other of rows) other.style.transform = ''
      // Letting go must not also click the song that was dragged.
      const swallow = (event: Event) => event.stopPropagation()
      addEventListener('click', swallow, { capture: true })
      setTimeout(() => removeEventListener('click', swallow, { capture: true }))
      onEnd(from, target)
    }

    const move = (event: PointerEvent) => {
      if (event.pointerId !== down.pointerId) return
      pointerY = event.clientY
      if (dragging) return
      const moved = Math.abs(pointerY + scrollY - startY)
      if (!touch && moved >= DRAG_THRESHOLD) start()
      // Moving before the hold is up is a swipe.
      else if (touch && moved > HOLD_WOBBLE) finish(from)
    }

    const start = () => {
      // The list may have been redrawn since the press.
      if (!row.isConnected) return finish(from)
      dragging = true
      held = touch
      const boxes = rows.map((other) => other.getBoundingClientRect())
      tops = boxes.map((box) => box.top + scrollY)
      heights = boxes.map((box) => box.height)
      row.classList.add('dragging')
      onStart()
      tick()
    }

    const holdTimer = touch ? setTimeout(start, HOLD_MS) : undefined
    document.addEventListener('pointermove', move, { signal })
    document.addEventListener('pointerup', (event) => {
      if (event.pointerId !== down.pointerId) return
      pointerY = event.clientY
      if (dragging) update()
      finish(to)
    }, { signal })
    document.addEventListener('pointercancel', (event) => {
      if (event.pointerId === down.pointerId) finish(from)
    }, { signal })
  })
}
