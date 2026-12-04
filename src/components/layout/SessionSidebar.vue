<template>
  <!-- Connections panel -->
  <aside v-show="isOpen" class="st-block st-hosts" :aria-label="t('sidebar.savedConnections')">
    <div class="st-block-header">
      <span class="st-label">{{ t('sidebar.savedConnections') }}</span>
      <span class="st-spacer"></span>
      <v-menu>
        <template #activator="{ props: menuProps }">
          <button
            class="st-icon-btn"
            :aria-label="t('sidebar.tooltips.importExport')"
            :title="t('sidebar.tooltips.importExport')"
            v-bind="menuProps"
          >
            <v-icon icon="mdi-swap-vertical" size="16" />
          </button>
        </template>
        <v-list density="compact">
          <v-list-item
            prepend-icon="mdi-import"
            :title="t('sidebar.tooltips.importConnections')"
            @click="importConnections"
          ></v-list-item>
          <v-list-item
            prepend-icon="mdi-export"
            :title="t('sidebar.tooltips.exportConnections')"
            @click="exportConnections"
          ></v-list-item>
          <v-list-item
            prepend-icon="mdi-file-cog-outline"
            :title="t('sidebar.tooltips.importSshConfig')"
            @click="importSshConfig"
          ></v-list-item>
        </v-list>
      </v-menu>
      <button
        class="st-icon-btn"
        :aria-label="t('sidebar.tooltips.newFolder')"
        :title="t('sidebar.tooltips.newFolder')"
        @click="openNewFolderDialog"
      >
        <v-icon icon="mdi-folder-plus-outline" size="16" />
      </button>
      <button
        class="st-icon-btn"
        :aria-label="t('sidebar.tooltips.newConnection')"
        :title="t('sidebar.tooltips.newConnection')"
        @click="showNewSessionModal = true"
      >
        <v-icon icon="mdi-plus" size="16" />
      </button>
    </div>

    <!-- Search -->
    <div class="st-hosts__search">
      <label class="st-hosts__field">
        <v-icon icon="mdi-magnify" size="16" />
        <input
          v-model="search"
          class="st-input"
          :placeholder="t('sidebar.searchPlaceholder')"
          :aria-label="t('sidebar.searchPlaceholder')"
        />
      </label>
    </div>

    <!-- Sessions Tree -->
    <v-list nav bg-color="transparent" class="flex-grow-1 overflow-y-auto py-0">
      <draggable
        v-model="visibleTree"
        item-key="id"
        tag="div"
        group="sessions"
        :disabled="isFiltering"
        :animation="200"
        :move="allowSortMove"
        @change="onDragChange"
        @start="onDragStart"
        @end="onDragEnd"
      >
        <template #item="{ element }">
          <div :data-node-id="element.id">
            <SessionTreeItem
              :item="element"
              :filtering="isFiltering"
              @select="openSavedConnection"
              @edit="handleEditConnection"
              @delete="deleteConnection"
              @delete-folder="deleteFolder"
              @create-session="handleCreateSessionInFolder"
              @create-folder="handleCreateFolderInFolder"
              @rename="handleRename"
              @move-item="handleMoveItem"
              @drag-start="onDragStart"
              @drag-end="onDragEnd"
            />
          </div>
        </template>
      </draggable>
    </v-list>

    <div class="st-hosts__footer">
      <button
        class="st-btn-gold"
        @click="terminalStore.createLocalSession(settingsStore.defaultShell || undefined)"
      >
        <v-icon icon="mdi-plus" size="16" />
        {{ t('session.newTerminal') }}
      </button>
    </div>
  </aside>

  <NewSessionModal
    v-model="showNewSessionModal"
    :edit-connection="
      editingConnection?.data &&
      'type' in editingConnection.data &&
      (editingConnection.data.type === 'ssh' || editingConnection.data.type === 'local')
        ? editingConnection.data
        : undefined
    "
    :initial-folder-id="targetFolderId"
    @create="handleCreateConnection"
  />

  <!-- New/Rename Folder Dialog -->
  <v-dialog v-model="showFolderDialog" max-width="420">
    <v-card>
      <v-card-title>{{
        editingFolder ? t('sidebar.renameFolder') : t('sidebar.newFolder')
      }}</v-card-title>
      <v-card-text>
        <v-text-field
          v-model="folderName"
          :label="t('sidebar.folderName')"
          autofocus
          @keyup.enter="saveFolder"
        ></v-text-field>
      </v-card-text>
      <v-card-actions>
        <v-spacer></v-spacer>
        <v-btn @click="showFolderDialog = false">{{ t('common.cancel') }}</v-btn>
        <v-btn variant="flat" color="primary" @click="saveFolder">{{ t('common.save') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { ref, onMounted, computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTerminalStore } from '../../stores/terminal'
import { useConnectionStore } from '../../stores/connections'
import { useSettingsStore } from '../../stores/settings'
import { useSnackbarStore } from '../../stores/snackbar'
import type { Connection, TreeNode, Folder } from '@/types/session'
import NewSessionModal from '../session/NewSessionModal.vue'
import SessionTreeItem from '../session/SessionTreeItem.vue'
import draggable from 'vuedraggable'
import { allowSortMove, finishTreeDrag, startTreeDrag } from '../session/treeDrop'

const props = defineProps<{
  modelValue: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const isOpen = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value),
})

const { t } = useI18n()
const terminalStore = useTerminalStore()
const connectionStore = useConnectionStore()
const settingsStore = useSettingsStore()
const snackbar = useSnackbarStore()
const showNewSessionModal = ref(false)
const editingConnection = ref<TreeNode | null>(null)
const search = ref('')

// Folder Dialog State
const showFolderDialog = ref(false)
const folderName = ref('')
const editingFolder = ref<TreeNode | null>(null)
const targetFolderId = ref<string | null>(null) // For creating session/folder inside a folder

// Tree Data for Draggable
const treeData = ref<TreeNode[]>([])
const isDragging = ref(false)

// While searching, show only matching connections (and their folders); drag-and-drop is off so
// the filtered list can't be persisted as a reorder
const isFiltering = computed(() => !!search.value.trim())

function filterTree(nodes: TreeNode[], query: string): TreeNode[] {
  return nodes.flatMap(node => {
    if (node.type === 'folder') {
      const children = filterTree(node.children || [], query)
      return children.length ? [{ ...node, children }] : []
    }
    const host = (node.data as Connection | undefined)?.host
    return node.name.toLowerCase().includes(query) || host?.toLowerCase().includes(query)
      ? [node]
      : []
  })
}

const visibleTree = computed({
  get: () =>
    isFiltering.value
      ? filterTree(treeData.value, search.value.trim().toLowerCase())
      : treeData.value,
  set: value => {
    if (!isFiltering.value) treeData.value = value
  },
})

// Sync treeData with store
watch(
  () => connectionStore.connectionTree,
  newTree => {
    if (!isDragging.value) {
      treeData.value = JSON.parse(JSON.stringify(newTree))
    }
  },
  { immediate: true, deep: true }
)

onMounted(() => {
  connectionStore.loadConnections()
})

// Drag and Drop Handler
function onDragChange(event: any) {
  if (event.moved) {
    // Update order of all items in this list
    updateListOrder(treeData.value, null)
  }
  if (event.added) {
    // Item moved to root
    updateListOrder(treeData.value, null)
  }
}

function onDragStart(evt: any) {
  isDragging.value = true
  startTreeDrag(evt)
}

function onDragEnd() {
  isDragging.value = false
  finishTreeDrag()
}

// Helper to update order and parent for a list of nodes
function updateListOrder(nodes: TreeNode[], parentId: string | null) {
  nodes.forEach((node, index) => {
    connectionStore.moveItem(node.id, parentId, index)
  })
}

// Passed down to children to handle their DnD changes
function handleMoveItem(event: any, parentId: string) {
  // This is called by children when their list changes
}

async function openSavedConnection(conn: Connection) {
  const existingSession = terminalStore.sessions.find(s => s.connectionId === conn.id)

  if (existingSession) {
    terminalStore.setActiveSession(existingSession.id)
    return
  }

  if (conn.type === 'local') {
    terminalStore.createLocalSession(conn.shell)
  } else {
    // Main merges the stored secrets using connectionId
    const config = { cols: 80, rows: 24, ...conn, connectionId: conn.id }
    const id = await window.electronAPI.session.create(config)

    terminalStore.addSession({
      id,
      title: conn.name,
      type: 'ssh',
      connectionId: conn.id, // Track which connection created this session
      config,
    })
  }
}

async function importSshConfig() {
  try {
    const { imported, skipped } = await window.electronAPI.store.importSshConfig()
    await connectionStore.loadConnections()
    snackbar.success(t('sidebar.sshConfigImported', { imported, skipped }))
  } catch (error: any) {
    snackbar.error(error?.message || String(error))
  }
}

async function importConnections() {
  try {
    const result = await window.electronAPI.store.importConnections()
    if (!result) return
    await connectionStore.loadConnections()
    snackbar.success(t('sidebar.sshConfigImported', result))
  } catch (error: any) {
    snackbar.error(error?.message || String(error))
  }
}

async function exportConnections() {
  try {
    const result = await window.electronAPI.store.exportConnections()
    if (result) snackbar.success(t('sidebar.connectionsExported', result))
  } catch (error: any) {
    snackbar.error(error?.message || String(error))
  }
}

async function handleCreateConnection(data: any) {
  const newConnection: Connection = {
    id: data.id || crypto.randomUUID(),
    name: data.name || (data.type === 'ssh' ? `${data.username}@${data.host}` : 'Terminal'),
    type: data.type || 'ssh',
    host: data.host,
    port: data.port ? parseInt(data.port) : undefined,
    username: data.username,
    authType: data.authType || 'password',
    password: data.password,
    privateKeyPath: data.privateKeyPath,
    passphrase: data.passphrase,
    parentId: targetFolderId.value || data.parentId, // Use target folder if set
    order: 9999, // Put at end
    // Local specific
    shell: data.shell,
    // SSH specific
    x11Forwarding: data.x11Forwarding,
    agentForward: data.agentForward,
    jumpConnectionId: data.jumpConnectionId || undefined, // cleared select gives null
  }

  await connectionStore.saveConnection(newConnection)
  editingConnection.value = null
  targetFolderId.value = null
  showNewSessionModal.value = false
}

function handleEditConnection(item: TreeNode) {
  editingConnection.value = item
  showNewSessionModal.value = true
}

async function deleteConnection(id: string) {
  if (confirm(t('sidebar.confirmDeleteConnection'))) {
    await connectionStore.deleteConnection(id)
  }
}

async function deleteFolder(id: string) {
  if (confirm(t('sidebar.confirmDeleteFolder'))) {
    await connectionStore.deleteFolder(id)
  }
}

// Folder Operations
function openNewFolderDialog() {
  editingFolder.value = null
  folderName.value = ''
  targetFolderId.value = null
  showFolderDialog.value = true
}

function handleCreateFolderInFolder(parentId: string) {
  editingFolder.value = null
  folderName.value = ''
  targetFolderId.value = parentId
  showFolderDialog.value = true
}

function handleCreateSessionInFolder(parentId: string) {
  targetFolderId.value = parentId
  editingConnection.value = null
  showNewSessionModal.value = true
}

function handleRename(item: TreeNode) {
  if (item.type === 'folder') {
    editingFolder.value = item
    folderName.value = item.name
    showFolderDialog.value = true
  } else {
    // For connection rename, we usually use edit modal, but could allow quick rename here
    // For now, just use edit modal
    handleEditConnection(item)
  }
}

async function saveFolder() {
  if (!folderName.value) return

  if (editingFolder.value) {
    // Rename
    const folder = connectionStore.folders[editingFolder.value.id]
    if (folder) {
      folder.name = folderName.value
      await connectionStore.saveFolder(folder)
    }
  } else {
    // Create
    const newFolder: Folder = {
      id: crypto.randomUUID(),
      name: folderName.value,
      parentId: targetFolderId.value,
      order: 9999,
    }
    await connectionStore.saveFolder(newFolder)
  }

  showFolderDialog.value = false
}
</script>

<style scoped>
.st-hosts {
  flex: 0 0 248px;
  width: 248px;
}

.st-hosts__search {
  padding: 8px;
}

.st-hosts__field {
  position: relative;
  display: block;
}

.st-hosts__field .v-icon {
  position: absolute;
  top: 50%;
  left: 12px;
  transform: translateY(-50%);
  color: var(--st-muted);
  pointer-events: none;
}

.st-hosts__field .st-input {
  width: 100%;
  padding-left: 36px;
}

.st-hosts__footer {
  padding: 8px;
  border-top: 1px solid var(--st-border-soft);
}
</style>
