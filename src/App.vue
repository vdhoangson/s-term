<template>
  <v-app>
    <div class="st-shell">
      <AppToolbar
        :sessions="tabSessions"
        :active-session-id="store.activeSessionId"
        @select-session="store.setActiveSession"
        @close-session="closeTab"
      />

      <div class="st-workspace">
        <SessionSidebar
          v-model="connectionSidebarOpen"
          :style="{ flexBasis: `${sizes.hosts}px`, width: `${sizes.hosts}px` }"
        />
        <ResizeHandle
          v-show="connectionSidebarOpen"
          dir="x"
          @start="dragStart('hosts')"
          @move="moveHosts"
          @end="saveSizes"
        />

        <main ref="blocksEl" class="st-blocks">
          <!-- Terminal block: every tab's pane layout stays mounted, only the active tab is shown -->
          <section
            v-if="store.sessions.length > 0"
            class="st-block st-block--focused st-terminal-block"
            :aria-label="activeSession?.title"
          >
            <div class="st-block-header">
              <v-icon icon="mdi-console" size="16" class="st-block-title--gold" />
              <span class="st-block-title st-block-title--gold">{{ activeSession?.title }}</span>
              <span class="st-chip">
                <span v-if="isSsh" class="st-chip__dot"></span>
                {{ isSsh ? `ssh · ${activeSession?.config?.host}` : $t('shell.local') }}
              </span>
              <span class="st-spacer"></span>
              <button
                v-if="activeSession"
                class="st-icon-btn"
                :aria-label="$t('session.closeTab', { title: activeSession.title })"
                :title="$t('session.closeTab', { title: activeSession.title })"
                @click="closeSession(activeSession.id)"
              >
                <v-icon icon="mdi-close" size="16" />
              </button>
            </div>

            <div class="st-terminal-body">
              <PaneLayout
                v-for="tab in store.tabs"
                v-show="store.activeTabId === tab.id"
                :key="tab.id"
                :node="tab.root"
                :tab="tab"
                @reconnect="handleReconnect"
                @close="closeSession"
              />
            </div>
          </section>

          <!-- Empty State -->
          <div v-else class="st-empty">
            <v-icon icon="mdi-console" size="64" class="mb-4" />
            <div class="st-empty__title">{{ $t('session.noActiveSessions') }}</div>
            <div class="st-empty__hint">{{ $t('session.selectFromSidebar') }}</div>
          </div>

          <!-- Right column: SFTP + monitoring for SSH sessions -->
          <ResizeHandle
            v-if="showSidePanels"
            dir="x"
            @start="dragStart('side')"
            @move="moveSide"
            @end="saveSizes"
          />
          <div
            v-if="showSidePanels"
            ref="sideColEl"
            class="st-side-col"
            :style="{ flexBasis: `${sizes.side}px` }"
          >
            <SessionSidePanel
              v-if="sftpSidebarOpen"
              v-model="sftpSidebarOpen"
              :session-id="store.activeSessionId!"
              :style="bothSidePanels ? { flexGrow: sizes.sftp } : undefined"
            />
            <ResizeHandle
              v-if="bothSidePanels"
              dir="y"
              @start="dragStart('sftp')"
              @move="moveSftp"
              @end="saveSizes"
            />
            <MonitoringPanel
              v-if="monitoringEnabled"
              :style="bothSidePanels ? { flexGrow: 1 - sizes.sftp } : undefined"
              :session-id="store.activeSessionId!"
              :session-name="activeSession!.title"
              @close="store.setMonitoringEnabled(store.activeSessionId!, false)"
            />
          </div>
        </main>

        <WidgetBar
          :hosts-open="connectionSidebarOpen"
          :sftp-open="sftpSidebarOpen"
          :monitoring-open="monitoringEnabled"
          :ssh-active="isSsh"
          @toggle-hosts="connectionSidebarOpen = !connectionSidebarOpen"
          @toggle-sftp="sftpSidebarOpen = !sftpSidebarOpen"
          @toggle-monitoring="toggleMonitoring"
          @open-settings="settingsModalOpen = true"
          @open-about="aboutModalOpen = true"
        />
      </div>
    </div>

    <!-- Update Notification -->
    <UpdateNotification />

    <!-- About Modal -->
    <AboutModal v-model="aboutModalOpen" />

    <!-- Settings Modal -->
    <SettingsModal v-model="settingsModalOpen" />

    <!-- Global Snackbar -->
    <AppSnackbar />
  </v-app>
</template>

<script setup lang="ts">
import { computed, reactive, ref, toRaw } from 'vue'
import { useI18n } from 'vue-i18n'
import AppToolbar from './components/layout/AppToolbar.vue'
import SessionSidebar from './components/layout/SessionSidebar.vue'
import WidgetBar from './components/layout/WidgetBar.vue'
import PaneLayout from './components/PaneLayout.vue'
import SessionSidePanel from './components/session/SessionSidePanel.vue'
import MonitoringPanel from './components/layout/MonitoringPanel.vue'
import UpdateNotification from './components/layout/UpdateNotification.vue'
import { leafIds } from './stores/layout'
import { useTerminalStore } from './stores/terminal'
import AboutModal from './components/AboutModal.vue'
import SettingsModal from './components/session/SettingsModal.vue'
import { onMounted, onUnmounted } from 'vue'
import { useSettingsStore } from './stores/settings'
import AppSnackbar from './components/common/AppSnackbar.vue'
import ResizeHandle from './components/common/ResizeHandle.vue'

const { t } = useI18n()
const store = useTerminalStore()
const settingsStore = useSettingsStore()

const connectionSidebarOpen = ref(true)
const sftpSidebarOpen = ref(true)

const activeSession = computed(() => {
  return store.sessions.find(s => s.id === store.activeSessionId)
})

// One tab button per tab, titled after its active pane
const tabSessions = computed(() =>
  store.tabs.flatMap(tab => store.sessions.filter(s => s.id === tab.activePaneId))
)

const isSsh = computed(() => activeSession.value?.type === 'ssh')

const monitoringEnabled = computed(() => {
  return activeSession.value?.monitoringEnabled || false
})

const showSidePanels = computed(
  () => isSsh.value && (sftpSidebarOpen.value || monitoringEnabled.value)
)

const bothSidePanels = computed(() => sftpSidebarOpen.value && monitoringEnabled.value)

// Panel sizes: hosts/side widths in px, sftp = share of the side column height when monitoring is open too
const SIZES_KEY = 'panelSizes'
const sizes = reactive({ hosts: 248, side: 420, sftp: 0.5 })
try {
  Object.assign(sizes, JSON.parse(localStorage.getItem(SIZES_KEY) || '{}'))
} catch {
  // ignore corrupt value, keep defaults
}
const saveSizes = () => localStorage.setItem(SIZES_KEY, JSON.stringify(sizes))
const clamp = (v: number, min: number, max: number) =>
  Math.min(Math.max(v, min), Math.max(min, max))

const blocksEl = ref<HTMLElement>()
const sideColEl = ref<HTMLElement>()
// Size at drag start; handles report offsets from that point
let base = 0
const dragStart = (key: keyof typeof sizes) => (base = sizes[key])
const moveHosts = (d: number) => (sizes.hosts = clamp(base + d, 180, 480))
const moveSide = (d: number) =>
  (sizes.side = clamp(base - d, 320, (blocksEl.value?.clientWidth ?? 0) - 320))
const moveSftp = (d: number) =>
  (sizes.sftp = clamp(base + d / (sideColEl.value?.clientHeight || 1), 0.15, 0.85))

function toggleMonitoring() {
  if (activeSession.value && store.activeSessionId) {
    const newValue = !monitoringEnabled.value
    store.setMonitoringEnabled(store.activeSessionId, newValue)
  }
}

// Session ids with a reconnect in flight, so repeated R presses don't open extra SSH sessions
const reconnecting = new Set<string>()

async function handleReconnect(sessionId: string) {
  const session = store.sessions.find(s => s.id === sessionId)
  if (!session || !session.config || reconnecting.has(sessionId)) return
  reconnecting.add(sessionId)

  try {
    // Kill old session
    window.electronAPI.session.kill(sessionId)

    // Create new session with same config
    // toRaw: IPC cannot clone the store's reactive proxy ("An object could not be cloned")
    const newId = await window.electronAPI.session.create(toRaw(session.config))

    // Update in store
    store.updateSessionId(sessionId, newId)
  } catch (error) {
    console.error('Failed to reconnect:', error)
  } finally {
    reconnecting.delete(sessionId)
  }
}

function closeSession(id: string) {
  const session = store.sessions.find(s => s.id === id)
  const title = session?.title || t('shell.thisSession')

  if (confirm(t('session.closeConfirm', { title }))) {
    window.electronAPI.session.kill(id)
    store.removeSession(id)
  }
}

// Closes every pane of the tab that holds this session
function closeTab(id: string) {
  const tab = store.tabs.find(tb => leafIds(tb.root).includes(id))
  if (!tab) return
  const title = store.sessions.find(s => s.id === id)?.title || t('shell.thisSession')

  if (confirm(t('session.closeConfirm', { title }))) {
    leafIds(tab.root).forEach(sessionId => {
      window.electronAPI.session.kill(sessionId)
      store.removeSession(sessionId)
    })
  }
}

const aboutModalOpen = ref(false)
const settingsModalOpen = ref(false)

onMounted(() => {
  // Load settings on startup
  settingsStore.loadSettings()

  // About modal listener
  if (window.electronAPI?.onOpenAbout) {
    const cleanup = window.electronAPI.onOpenAbout(() => {
      aboutModalOpen.value = true
    })
    onUnmounted(cleanup)
  }

  // Settings modal listener
  if (window.electronAPI?.onOpenSettings) {
    const cleanupSettings = window.electronAPI.onOpenSettings(() => {
      settingsModalOpen.value = true
    })
    onUnmounted(cleanupSettings)
  }
})
</script>

<style scoped>
.st-shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;
  background: var(--st-bg);
  color: var(--st-text);
  font-size: var(--st-fs-md);
}

.st-workspace {
  display: flex;
  flex: 1 1 0;
  gap: 8px;
  min-height: 0;
  padding: 8px;
}

.st-blocks {
  display: flex;
  flex: 1 1 0;
  gap: 8px;
  min-width: 0;
  min-height: 0;
}

.st-terminal-block {
  flex: 1 1 0;
  min-width: 320px;
}

.st-terminal-body {
  position: relative;
  flex: 1 1 0;
  min-height: 0;
}

.st-side-col {
  display: flex;
  flex: 0 1 420px;
  flex-direction: column;
  gap: 8px;
  min-width: 320px;
  min-height: 0;
}

.st-chip {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  height: var(--st-ctl-sm);
  padding: 0 8px;
  border: 1px solid var(--st-chip-border);
  border-radius: var(--st-r-xl);
  background: var(--st-chip-bg);
  color: var(--st-chip-text);
  font-family: var(--st-font-mono);
  font-size: var(--st-fs-xs);
  white-space: nowrap;
}

.st-chip__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: rgb(var(--v-theme-success));
}

.st-empty {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 0;
  border: 1px dashed var(--st-border);
  border-radius: var(--st-r-lg);
  color: var(--st-muted);
  text-align: center;
}

.st-empty__title {
  color: var(--st-text);
  font-size: var(--st-fs-2xl);
  font-weight: 600;
}

.st-empty__hint {
  margin-top: 8px;
  font-size: var(--st-fs-md);
}

.st-empty .v-icon {
  color: var(--st-gold);
  opacity: 0.6;
}
</style>
