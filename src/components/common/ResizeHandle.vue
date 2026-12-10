<template>
  <div
    class="st-resizer"
    :class="[`st-resizer--${dir}`, { 'st-resizer--dragging': dragging }]"
    role="separator"
    :aria-orientation="dir === 'x' ? 'vertical' : 'horizontal'"
    @pointerdown="onDown"
  ></div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

// Drag gutter that sits in the 8px gap between two blocks. Emits the pointer offset from drag start.
const props = defineProps<{ dir: 'x' | 'y' }>()

const emit = defineEmits<{
  start: []
  move: [delta: number]
  end: []
}>()

const dragging = ref(false)

function onDown(e: PointerEvent) {
  if (e.button !== 0) return
  e.preventDefault()
  const el = e.currentTarget as HTMLElement
  const pos = (ev: PointerEvent) => (props.dir === 'x' ? ev.clientX : ev.clientY)
  const start = pos(e)

  const onMove = (ev: PointerEvent) => emit('move', pos(ev) - start)
  const onEnd = () => {
    el.removeEventListener('pointermove', onMove)
    el.removeEventListener('lostpointercapture', onEnd)
    dragging.value = false
    document.body.classList.remove('st-resizing', `st-resizing--${props.dir}`)
    emit('end')
  }

  el.setPointerCapture(e.pointerId)
  el.addEventListener('pointermove', onMove)
  el.addEventListener('lostpointercapture', onEnd)
  dragging.value = true
  document.body.classList.add('st-resizing', `st-resizing--${props.dir}`)
  emit('start')
}
</script>

<style scoped>
/* Negative margins cancel the parent's 8px flex gap, so the handle covers exactly that gap */
.st-resizer {
  position: relative;
  flex: 0 0 8px;
  touch-action: none;
}

.st-resizer--x {
  margin: 0 -8px;
  cursor: col-resize;
}

.st-resizer--y {
  margin: -8px 0;
  cursor: row-resize;
}

.st-resizer::after {
  position: absolute;
  border-radius: 2px;
  background: transparent;
  content: '';
  transition: background-color 0.15s;
}

.st-resizer--x::after {
  top: 0;
  bottom: 0;
  left: 3px;
  width: 2px;
}

.st-resizer--y::after {
  top: 3px;
  right: 0;
  left: 0;
  height: 2px;
}

.st-resizer:hover::after,
.st-resizer--dragging::after {
  background: var(--st-gold);
}
</style>

<style>
body.st-resizing {
  user-select: none;
}

body.st-resizing--x {
  cursor: col-resize;
}

body.st-resizing--y {
  cursor: row-resize;
}
</style>
