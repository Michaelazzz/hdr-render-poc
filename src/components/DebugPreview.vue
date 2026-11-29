<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { demoScene, demoShapes } from '@/engine/scene/demoScene'
import { sceneAt, frameCount } from '@/engine/scene/animate'
import { drawDebug } from '@/debug/canvas2d'

const canvas = ref<HTMLCanvasElement | null>(null)
const frame = ref(0)
const playing = ref(true)
const total = frameCount(demoScene)

let ctx: CanvasRenderingContext2D | null = null
let raf = 0
let startMs = 0
let startFrame = 0

function render() {
  if (ctx) drawDebug(ctx, sceneAt(demoScene, demoShapes, frame.value))
}

function tick(now: number) {
  if (playing.value) {
    // derive the frame from elapsed time, so playback runs at 30 fps
    // whatever the display's refresh rate
    const elapsed = (now - startMs) / 1000
    frame.value = (startFrame + Math.floor(elapsed * demoScene.fps)) % total
  }
  render()
  raf = requestAnimationFrame(tick)
}

function resetClock() {
  startMs = performance.now()
  startFrame = frame.value
}

watch(playing, resetClock) // resume from the current frame
watch(frame, () => {
  if (!playing.value) render()
})

onMounted(() => {
  ctx = canvas.value!.getContext('2d')
  resetClock()
  raf = requestAnimationFrame(tick)
})
onBeforeUnmount(() => cancelAnimationFrame(raf))
</script>

<template>
  <section>
    <canvas ref="canvas" :width="demoScene.width" :height="demoScene.height" />
    <div>
      <button @click="playing = !playing">{{ playing ? 'Pause' : 'Play' }}</button>
      <input
        type="range"
        min="0"
        :max="total - 1"
        v-model.number="frame"
        @input="playing = false"
      />
      <span>frame {{ frame }} / {{ total - 1 }} ({{ (frame / demoScene.fps).toFixed(2) }} s)</span>
    </div>
  </section>
</template>

<style scoped>
canvas {
  width: 100%;
  max-width: 1280px;
  aspect-ratio: 16 / 9;
  display: block;
}
</style>
