// Column-major 3×3, column vectors: p' = M·p. In multiply(a, b), b applies first.
export type Mat3 = Float32Array // length 9

export const identity = (): Mat3 =>
  // prettier-ignore
  new Float32Array([
    1,
    0,
    0, // column 0
    0,
    1,
    0, // column 1
    0,
    0,
    1, // column 2
  ])

export const translate = (tx: number, ty: number): Mat3 =>
  // prettier-ignore
  new Float32Array([
    1,
    0,
    0, // column 0
    0,
    1,
    0, // column 1
    tx,
    ty,
    1, // column 2
  ])

export const rotate = (radians: number): Mat3 => {
  // prettier-ignore
  const c = Math.cos(radians)
  const s = Math.sin(radians)
  // prettier-ignore
  return new Float32Array([
     c, s, 0,   // column 0
    -s, c, 0,   // column 1
     0, 0, 1,   // column 2
  ])
}

export const scale = (sx: number, sy: number): Mat3 =>
  // prettier-ignore
  new Float32Array([
    sx,
    0,
    0, // column 0
    0,
    sy,
    0, // column 1
    0,
    0,
    1, // column 2
  ])

export const skew = (ax: number, ay: number): Mat3 =>
  // prettier-ignore
  new Float32Array([
    1,
    Math.tan(ay),
    0, // column 0
    Math.tan(ax),
    1,
    0, // column 1
    0,
    0,
    1, // column 2
  ])

export function multiply(a: Mat3, b: Mat3): Mat3 {
  const out = new Float32Array(9)
  for (let c = 0; c < 3; c++) {
    // each column of the result
    for (let r = 0; r < 3; r++) {
      // each row of the result
      let sum = 0
      for (let k = 0; k < 3; k++) {
        // walk along row r of a / down column c of b
        sum += a[k * 3 + r]! * b[c * 3 + k]!
      }
      out[c * 3 + r] = sum
    }
  }
  return out
}

export const compose = (...ms: Mat3[]): Mat3 => ms.reduce((acc, m) => multiply(acc, m), identity())

export function transformPoint(m: Mat3, x: number, y: number): [number, number] {
  return [m[0]! * x + m[3]! * y + m[6]!, m[1]! * x + m[4]! * y + m[7]!]
}

export const pixelToClip = (w: number, h: number): Mat3 =>
  // prettier-ignore
  new Float32Array([
    2 / w,
    0,
    0, // column 0
    0,
    -2 / h,
    0, // column 1
    -1,
    1,
    1, // column 2
  ])

export function toWgslMat3(m: Mat3): Float32Array {
  const out = new Float32Array(12) // starts zero-filled, so padding is 0
  for (let c = 0; c < 3; c++) {
    out[c * 4 + 0] = m[c * 3 + 0]!
    out[c * 4 + 1] = m[c * 3 + 1]!
    out[c * 4 + 2] = m[c * 3 + 2]!
  }
  return out
}
