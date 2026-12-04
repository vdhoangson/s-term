import { ref } from 'vue'
import { useConnectionStore } from '../../stores/connections'

// Shared across every (nested) draggable list in the sessions tree: dropping onto a folder row
// moves the dragged node into that folder.
export const draggingId = ref<string | null>(null)
export const dropFolderId = ref<string | null>(null)

export function startTreeDrag(evt: { item?: HTMLElement }) {
  draggingId.value = evt.item?.dataset.nodeId ?? null
  dropFolderId.value = null
}

// Sortable `move` hook: hovering a folder row means "drop into", so don't reorder around it
export function allowSortMove(_evt: unknown, originalEvent?: Event) {
  return !(originalEvent?.target as Element | null)?.closest?.('.folder-row')
}

// A folder can't go into itself or one of its own descendants
export function canDropInto(folderId: string) {
  const dragged = draggingId.value
  if (!dragged) return false
  const folders = useConnectionStore().folders
  for (let f = folders[folderId]; f; f = f.parentId ? folders[f.parentId] : undefined) {
    if (f.id === dragged) return false
  }
  return true
}

export async function finishTreeDrag() {
  const itemId = draggingId.value
  const folderId = dropFolderId.value
  draggingId.value = null
  dropFolderId.value = null
  if (!itemId || !folderId) return

  const store = useConnectionStore()
  const siblings = [
    ...store.connections.filter(c => c.parentId === folderId && c.id !== itemId),
    ...Object.values(store.folders).filter(f => f.parentId === folderId && f.id !== itemId),
  ]
  const order = siblings.reduce((max, n) => Math.max(max, n.order ?? 0), -1) + 1
  await store.moveItem(itemId, folderId, order)
}
