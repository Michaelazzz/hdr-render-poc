import { ref, shallowRef, onMounted, onBeforeUnmount, type Ref } from 'vue'

export function useRenderer(canvas: Ref<HTMLCanvasElement | null>) {
  // Small, reactive UI state only
  const status = ref<'idle' | 'rendering' | 'done' | 'error'>('idle')
  const framesDone = ref(0)

  // Heavy objects stay out of deep reactivity
  const frames = shallowRef<Float32Array[]>([])
  let device: GPUDevice | null = null

  onMounted(async () => {
    const adapter = await navigator.gpu?.requestAdapter()
    if (!adapter) {
      status.value = 'error'
      return
    }
    device = await adapter.requestDevice()
  })

  onBeforeUnmount(() => device?.destroy())

  async function start() {
    /* render loop goes here */
  }

  return { status, framesDone, frames, start }
}
