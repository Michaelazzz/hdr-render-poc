<script setup lang="ts">
import { ref } from 'vue'
import { useRenderer } from '@/composables/useRenderer'
import DebugPreview from '@/components/DebugPreview.vue'

const canvas = ref<HTMLCanvasElement | null>(null)
const {
  status,
  framesDone,
  totalFrames,
  lastRunMs,
  frames,
  keepFrames,
  encodeVideo,
  encoded,
  start,
  cancel,
  verify,
  verifyYuvConversion,
  downloadVideo,
} = useRenderer(canvas)
</script>

<template>
  <main>
    <h2>Render preview (WebGPU, SDR estimate)</h2>
    <canvas ref="canvas" width="1280" height="720" class="preview" />
    <button :disabled="status === 'rendering'" @click="start">Render</button>
    <button :disabled="status !== 'rendering'" @click="cancel">Cancel</button>
    <button :disabled="status === 'rendering'" @click="verify">Verify preview</button>
    <button :disabled="status === 'rendering'" @click="verifyYuvConversion">
      Verify YUV conversion
    </button>
    <label
      ><input type="checkbox" v-model="keepFrames" :disabled="status === 'rendering'" /> Keep float
      frames (~2.2 GB)</label
    >
    <label
      ><input type="checkbox" v-model="encodeVideo" :disabled="status === 'rendering'" /> Encode HDR
      video (VP9 Profile 2)</label
    >
    <button :disabled="!encoded || status === 'rendering'" @click="downloadVideo">
      Download HDR video (.webm)
    </button>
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
