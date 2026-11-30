<script setup lang="ts">
import { ref } from 'vue'
import { useRenderer } from '@/composables/useRenderer'
import DebugPreview from '@/components/DebugPreview.vue'

const canvas = ref<HTMLCanvasElement | null>(null)
const { status, framesDone, totalFrames, lastRunMs, start, cancel, verify } = useRenderer(canvas)
</script>

<template>
  <main>
    <h2>Render preview (WebGPU, SDR estimate)</h2>
    <canvas ref="canvas" width="1280" height="720" class="preview" />
    <button :disabled="status === 'rendering'" @click="start">Render</button>
    <button :disabled="status === 'rendering'" @click="verify">Verify preview</button>
    <button :disabled="status !== 'rendering'" @click="cancel">Cancel</button>
    <p>
      {{ status }} — {{ framesDone }} / {{ totalFrames }} frames
      <span v-if="lastRunMs !== null">({{ (lastRunMs / 1000).toFixed(2) }} s)</span>
    </p>

    <h2>Debug preview (Canvas2D, motion only)</h2>
    <DebugPreview />
  </main>
</template>

<style scoped>
.preview {
  width: 100%;
  max-width: 1280px;
  aspect-ratio: 16 / 9;
  display: block;
  background: #000;
}
</style>
