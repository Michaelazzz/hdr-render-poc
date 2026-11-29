<script setup lang="ts">
import { ref } from 'vue'
import { useRenderer } from '@/composables/useRenderer'
import DebugPreview from '@/components/DebugPreview.vue'

const canvas = ref<HTMLCanvasElement | null>(null)
const { status, framesDone, start } = useRenderer(canvas)
</script>

<template>
  <main>
    <h2>Debug preview (Canvas2D, motion only)</h2>
    <DebugPreview />
    <canvas ref="canvas" width="1280" height="720" />
    <button :disabled="status === 'rendering'" @click="start">Render</button>
    <p>{{ status }} — {{ framesDone }} / 300 frames</p>
  </main>
</template>
