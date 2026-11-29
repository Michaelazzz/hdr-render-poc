<script setup lang="ts">
import { ref } from 'vue'
import { useRenderer } from '@/composables/useRenderer'
import DebugPreview from '@/components/DebugPreview.vue'

const canvas = ref<HTMLCanvasElement | null>(null)
const { status, framesDone, totalFrames, lastRunMs, start, cancel } = useRenderer()
</script>

<template>
  <main>
    <h2>Debug preview (Canvas2D, motion only)</h2>
    <DebugPreview />
    <canvas ref="canvas" width="1280" height="720" />
    <button :disabled="status === 'rendering'" @click="start">Render</button>
    <button :disabled="status !== 'rendering'" @click="cancel">Cancel</button>
    <p>
      {{ status }} — {{ framesDone }} / {{ totalFrames }} frames
      <span v-if="lastRunMs !== null">({{ (lastRunMs / 1000).toFixed(2) }} s)</span>
    </p>
  </main>
</template>
