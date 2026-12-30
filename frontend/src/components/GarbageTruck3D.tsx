import React, { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { ContactShadows, Environment, Lightformer, OrbitControls, useGLTF, useProgress } from '@react-three/drei'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'

export const DEFAULT_TRUCK_MODEL_URL = '/models/garbage_truck/truck-empty-optimized.glb'
export const DEFAULT_GARBAGE_MODEL_URL = '/models/garbage_truck/garbage-optimized.glb'

export const ORIGINAL_TRUCK_MODEL_URL = '/models/garbage_truck/truck-empty.glb'
export const ORIGINAL_GARBAGE_MODEL_URL = '/models/garbage_truck/garbage.glb'

/** Use Three.js's bundled MeshoptDecoder directly for gltfpack 1.3 compatibility */
function extendWithMeshopt(loader: unknown) {
  const gltfLoader = loader as { setMeshoptDecoder?: (decoder: typeof MeshoptDecoder) => void }
  gltfLoader.setMeshoptDecoder?.(MeshoptDecoder)
}

export interface AssetTextureInfo {
  slot: 'baseColor' | 'metallicRoughness' | 'normal' | 'emissive' | 'ao'
  width: number
  height: number
  loaded: boolean
  colorSpace: string
}

export interface AssetInspectionSummary {
  url: string
  meshCount: number
  materialCount: number
  vertexCount: number
  triangleCount: number
  boundingBoxSize: [number, number, number]
  textures: AssetTextureInfo[]
}

export interface TruckInspectionReport {
  truck: AssetInspectionSummary
  garbage: AssetInspectionSummary | null
  fillPercentage: number
  clipHeightY: number
  containerInterior: {
    minX: number
    maxX: number
    floorY: number
    ceilingY: number
    backZ: number
    frontZ: number
  }
}

export interface ContainerBounds {
  /** Interior left wall (cab side) in grounded truck space (wheel bottom at y = 0) */
  minX: number
  /** Interior right wall (rear packer side) in grounded truck space */
  maxX: number
  /** Interior container floor surface Y */
  floorY: number
  /** Interior container ceiling surface Y */
  ceilingY: number
  /** Inner surface of the opaque back (-Z) wall */
  backZ: number
  /** Inner clearance behind the open cutaway (+Z) front rim */
  frontZ: number
  /** Z position where the optional translucent green viewing pane mounts */
  glassZ: number
}

/**
 * Calibrated from read-only cavity inspection of truck-empty.glb
 * (optimized bounds 1.9029 x 0.8038 x 0.6850, within <0.08% of original).
 * Opening spans X=[-0.30, +0.465], Y=[-0.12, +0.28], Z=[-0.296, +0.316].
 */
export const DEFAULT_CONTAINER_BOUNDS: ContainerBounds = {
  minX: -0.292,
  maxX: 0.456,
  floorY: 0.285,
  ceilingY: 0.675,
  backZ: -0.28,
  frontZ: 0.285,
  glassZ: 0.306,
}

export interface GarbageTruck3DProps {
  /** Path to the empty truck GLB inside public/ */
  truckModelUrl?: string
  /** Path to the separate garbage pile GLB inside public/ */
  garbageModelUrl?: string
  /** Target fill percentage (0 = empty, 100 = full container), smoothly animated bottom-up */
  fillPercentage?: number
  /** Optional callback fired when the animated rounded display fill value changes */
  onDisplayFillChange?: (displayFill: number) => void
  /** Show the optional translucent green viewing pane across the cutaway opening */
  showGlassOverlay?: boolean
  /** Show subtle natural household-waste accumulation along the moving fill boundary */
  showAccumulationLayer?: boolean
  /** Optional override for interior container clipping bounds */
  containerBounds?: Partial<ContainerBounds>
  /** Optional viewer container height */
  height?: number | string
  /** Optional callback fired with combined inspection metadata once models load */
  onInspect?: (report: TruckInspectionReport) => void
  /** Enable subtle interactive camera orbit around the default side profile */
  interactive?: boolean
  /** Show floating camera hint and reset button */
  showControls?: boolean
  /** Canvas background color (defaults to clean white for GitHub-style panel) */
  backgroundColor?: string
  /** Multiplier for default camera distance (<1 frames truck closer/larger) */
  cameraDistanceScale?: number
  /** Optional extra CSS class */
  className?: string
  /** Accessible label */
  ariaLabel?: string
}

interface ErrorBoundaryState {
  hasError: boolean
  message: string
}

class TruckErrorBoundary extends Component<
  { children: React.ReactNode; onReset?: () => void },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unable to load the 3D truck models.',
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="truck3d-status truck3d-error" role="alert">
          <strong>3D preview unavailable</strong>
          <span>{this.state.message}</span>
          <button
            type="button"
            className="truck3d-btn"
            onClick={() => {
              this.setState({ hasError: false, message: '' })
              this.props.onReset?.()
            }}
          >
            Retry
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

/** Deterministic PRNG (Mulberry32) so accumulation debris never flickers across renders */
function createSeededRandom(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function getTextureDimensions(tex: THREE.Texture | null | undefined): [number, number] {
  const img = tex?.image as
    | { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number }
    | undefined
  if (!img) return [0, 0]
  return [img.naturalWidth || img.width || 0, img.naturalHeight || img.height || 0]
}

function summarizeAsset(url: string, root: THREE.Object3D): AssetInspectionSummary {
  let meshCount = 0
  let vertexCount = 0
  let triangleCount = 0
  const materialSet = new Set<THREE.Material>()
  const textures: AssetTextureInfo[] = []

  root.updateMatrixWorld(true)

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh
      meshCount += 1
      const geom = mesh.geometry
      const posAttr = geom.getAttribute('position')
      if (posAttr) vertexCount += posAttr.count
      if (geom.index) triangleCount += Math.floor(geom.index.count / 3)
      else if (posAttr) triangleCount += Math.floor(posAttr.count / 3)

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      mats.forEach((m) => m && materialSet.add(m))
    }
  })

  materialSet.forEach((mat) => {
    const std = mat as THREE.MeshStandardMaterial
    const slots: Array<{ key: AssetTextureInfo['slot']; tex: THREE.Texture | null | undefined }> = [
      { key: 'baseColor', tex: std.map },
      { key: 'metallicRoughness', tex: std.roughnessMap || std.metalnessMap },
      { key: 'normal', tex: std.normalMap },
      { key: 'emissive', tex: std.emissiveMap },
      { key: 'ao', tex: std.aoMap },
    ]
    slots.forEach(({ key, tex }) => {
      if (!tex) return
      const [width, height] = getTextureDimensions(tex)
      textures.push({
        slot: key,
        width,
        height,
        loaded: width > 0 && height > 0,
        colorSpace: String(tex.colorSpace || ''),
      })
    })
  })

  const box = new THREE.Box3().setFromObject(root)
  const size = new THREE.Vector3()
  box.getSize(size)

  return {
    url,
    meshCount,
    materialCount: materialSet.size,
    vertexCount,
    triangleCount,
    boundingBoxSize: [Number(size.x.toFixed(4)), Number(size.y.toFixed(4)), Number(size.z.toFixed(4))],
    textures,
  }
}

function tuneMaterials(root: THREE.Object3D, maxAnisotropy: number, cloneMaterials = false) {
  root.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return
    const mesh = child as THREE.Mesh
    mesh.castShadow = true
    mesh.receiveShadow = true

    const sourceMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const updated = sourceMats.map((m) => {
      const mat = (cloneMaterials ? m.clone() : m) as THREE.MeshStandardMaterial
      if (mat.map) {
        mat.map.anisotropy = maxAnisotropy
        mat.map.needsUpdate = true
      }
      if (mat.normalMap) mat.normalMap.anisotropy = maxAnisotropy
      if (mat.roughnessMap) mat.roughnessMap.anisotropy = maxAnisotropy
      mat.envMapIntensity = 0.9
      mat.needsUpdate = true
      return mat
    })
    mesh.material = Array.isArray(mesh.material) ? updated : updated[0]
  })
}

interface GarbageHeightMap {
  cols: number
  rows: number
  minY: Float32Array
  maxY: Float32Array
  hasData: Uint8Array
}

/**
 * Samples the actual transformed garbage mesh inside the clipped container cavity into a 2D
 * column map (minY, maxY). Used to keep boundary accumulation debris strictly anchored to cells
 * actively intersected by the clipping plane — zero floating debris over slopes or above 80%–100%.
 */
function buildGarbageHeightMap(
  root: THREE.Object3D,
  position: THREE.Vector3,
  scale: number,
  bounds: ContainerBounds,
  cols = 18,
  rows = 14
): GarbageHeightMap {
  const count = cols * rows
  const minY = new Float32Array(count).fill(Infinity)
  const maxY = new Float32Array(count).fill(-Infinity)
  const hasData = new Uint8Array(count)

  const width = bounds.maxX - bounds.minX
  const depth = bounds.frontZ - bounds.backZ
  const v = new THREE.Vector3()
  const mat = new THREE.Matrix4()
  const rootMatrix = new THREE.Matrix4().compose(
    position,
    new THREE.Quaternion(),
    new THREE.Vector3(scale, scale, scale)
  )

  root.updateMatrixWorld(true)
  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return
    const mesh = obj as THREE.Mesh
    const posAttr = mesh.geometry.getAttribute('position')
    if (!posAttr) return

    mat.multiplyMatrices(rootMatrix, mesh.matrixWorld)
    const step = posAttr.count > 100000 ? 2 : 1

    for (let i = 0; i < posAttr.count; i += step) {
      v.fromBufferAttribute(posAttr, i).applyMatrix4(mat)
      if (v.x < bounds.minX || v.x > bounds.maxX || v.z < bounds.backZ || v.z > bounds.frontZ) continue
      if (v.y < bounds.floorY - 0.01) continue

      const ix = Math.min(cols - 1, Math.max(0, Math.floor(((v.x - bounds.minX) / width) * cols)))
      const iz = Math.min(rows - 1, Math.max(0, Math.floor(((v.z - bounds.backZ) / depth) * rows)))
      const idx = iz * cols + ix
      hasData[idx] = 1
      if (v.y < minY[idx]) minY[idx] = v.y
      if (v.y > maxY[idx]) maxY[idx] = v.y
    }
  })

  return { cols, rows, minY, maxY, hasData }
}

/** Smooth bilinear lookup of real garbage column bounds at world (x, z). */
function sampleHeightMap(
  map: GarbageHeightMap,
  bounds: ContainerBounds,
  x: number,
  z: number
): { valid: boolean; minY: number; maxY: number } {
  const width = bounds.maxX - bounds.minX
  const depth = bounds.frontZ - bounds.backZ
  const fx = THREE.MathUtils.clamp(((x - bounds.minX) / width) * map.cols, 0, map.cols - 1)
  const fz = THREE.MathUtils.clamp(((z - bounds.backZ) / depth) * map.rows, 0, map.rows - 1)

  const x0 = Math.floor(fx)
  const z0 = Math.floor(fz)
  const x1 = Math.min(map.cols - 1, x0 + 1)
  const z1 = Math.min(map.rows - 1, z0 + 1)

  // Conservative minimum of neighboring tops prevents debris from ever overhanging a slope edge
  let count = 0
  let sumMax = 0
  let minTop = Infinity
  let localMinY = Infinity
  const neighbors = [
    z0 * map.cols + x0,
    z0 * map.cols + x1,
    z1 * map.cols + x0,
    z1 * map.cols + x1,
  ]
  for (const idx of neighbors) {
    if (map.hasData[idx]) {
      count++
      sumMax += map.maxY[idx]
      if (map.maxY[idx] < minTop) minTop = map.maxY[idx]
      if (map.minY[idx] < localMinY) localMinY = map.minY[idx]
    }
  }

  if (count === 0) return { valid: false, minY: 0, maxY: 0 }
  // Blend min and avg slightly toward the lower edge so nothing pokes into empty air on sloped faces
  const safeTop = Math.min(sumMax / count, minTop + 0.018)
  return { valid: true, minY: localMinY, maxY: safeTop }
}

interface AccumulationPiece {
  x: number
  z: number
  embedY: number
  colMinY: number
  colMaxY: number
  baseScale: THREE.Vector3
  quat: THREE.Quaternion
}

interface AccumulationController {
  update: (clipY: number, show: boolean) => void
}

/**
 * Lightweight instanced household-waste accumulation layer riding ONLY on active clipping intersections.
 * Each piece samples the actual garbage heightmap at its (x, z) coordinate and smoothly shrinks to 0
 * once clipY rises above the real bag/box surface at that location — completely eliminating floating
 * debris at 80%–100% fill and from side/3/4 angles.
 */
interface AccumulationLayerProps {
  bounds: ContainerBounds
  heightMap: GarbageHeightMap
  wallClipPlanes: THREE.Plane[]
  controllerRef: React.MutableRefObject<AccumulationController | null>
  initialClipY: number
  visible: boolean
}

function FillSurfaceAccumulation({
  bounds,
  heightMap,
  wallClipPlanes,
  controllerRef,
  initialClipY,
  visible,
}: AccumulationLayerProps) {
  const groupRef = useRef<THREE.Group>(null)
  const paperRef = useRef<THREE.InstancedMesh>(null)
  const cardboardRef = useRef<THREE.InstancedMesh>(null)
  const packagingRef = useRef<THREE.InstancedMesh>(null)

  const resources = useMemo(() => {
    const paperGeo = new THREE.IcosahedronGeometry(1, 1)
    const pPos = paperGeo.attributes.position
    const randG = createSeededRandom(1013)
    for (let i = 0; i < pPos.count; i++) {
      const x = pPos.getX(i)
      const y = pPos.getY(i)
      const z = pPos.getZ(i)
      const crinkle = 0.72 + Math.sin(x * 5.2 + z * 3.7) * 0.16 + Math.cos(y * 6.1 - x * 2.9) * 0.12 + (randG() - 0.5) * 0.14
      pPos.setXYZ(i, x * crinkle * 1.15, y * crinkle * 0.78, z * crinkle)
    }
    paperGeo.computeVertexNormals()

    const cardboardGeo = new THREE.BoxGeometry(1, 0.22, 0.78, 2, 1, 2)
    const cPos = cardboardGeo.attributes.position
    for (let i = 0; i < cPos.count; i++) {
      const x = cPos.getX(i)
      const y = cPos.getY(i)
      const z = cPos.getZ(i)
      cPos.setY(i, y + Math.sin(x * 3.0) * 0.08 + Math.cos(z * 2.5) * 0.05)
    }
    cardboardGeo.computeVertexNormals()

    const packagingGeo = new THREE.DodecahedronGeometry(1, 0)
    const kPos = packagingGeo.attributes.position
    for (let i = 0; i < kPos.count; i++) {
      const x = kPos.getX(i)
      const y = kPos.getY(i)
      const z = kPos.getZ(i)
      const squish = 0.78 + Math.sin(x * 4.5 - y * 3.1) * 0.15
      kPos.setXYZ(i, x * squish * 1.2, y * squish * 0.68, z * squish * 1.05)
    }
    packagingGeo.computeVertexNormals()

    const paperMat = new THREE.MeshStandardMaterial({
      roughness: 0.92,
      metalness: 0.0,
      clippingPlanes: wallClipPlanes,
      clipShadows: true,
    })
    const cardboardMat = new THREE.MeshStandardMaterial({
      roughness: 0.88,
      metalness: 0.02,
      clippingPlanes: wallClipPlanes,
      clipShadows: true,
    })
    const packagingMat = new THREE.MeshStandardMaterial({
      roughness: 0.56,
      metalness: 0.06,
      clippingPlanes: wallClipPlanes,
      clipShadows: true,
    })

    return { paperGeo, cardboardGeo, packagingGeo, paperMat, cardboardMat, packagingMat }
  }, [wallClipPlanes])

  useEffect(() => {
    return () => {
      resources.paperGeo.dispose()
      resources.cardboardGeo.dispose()
      resources.packagingGeo.dispose()
      resources.paperMat.dispose()
      resources.cardboardMat.dispose()
      resources.packagingMat.dispose()
    }
  }, [resources])

  // Pre-compute anchored piece descriptors strictly inside real garbage columns
  const layers = useMemo(() => {
    const width = bounds.maxX - bounds.minX
    const depth = bounds.frontZ - bounds.backZ
    const cx = (bounds.minX + bounds.maxX) / 2
    const cz = (bounds.backZ + bounds.frontZ) / 2
    const euler = new THREE.Euler()

    const build = (
      count: number,
      seed: number,
      palette: string[],
      scaleRange: [number, number],
      embedRange: [number, number],
      edgePad: number
    ) => {
      const rand = createSeededRandom(seed)
      const usableW = Math.max(0.1, width - edgePad * 2)
      const usableD = Math.max(0.1, depth - edgePad * 2)
      const pieces: AccumulationPiece[] = []
      const colors: string[] = []
      const hslJitters: Array<[number, number, number]> = []

      let attempts = 0
      while (pieces.length < count && attempts < count * 6) {
        attempts++
        const u = (pieces.length + 0.1 + rand() * 0.8) / count
        const x = THREE.MathUtils.clamp(
          cx + (u - 0.5) * usableW + (rand() - 0.5) * 0.09,
          bounds.minX + edgePad,
          bounds.maxX - edgePad
        )
        const z = THREE.MathUtils.clamp(
          cz + (rand() - 0.5) * usableD,
          bounds.backZ + edgePad,
          bounds.frontZ - edgePad
        )

        const col = sampleHeightMap(heightMap, bounds, x, z)
        if (!col.valid || col.maxY - bounds.floorY < 0.025) continue

        // Subtle mound lift matching the previous accumulation look (higher at center/back, lower at glass front)
        const nx = (x - cx) / (width * 0.5)
        const nz = (z - cz) / (depth * 0.5)
        const mound = Math.max(0, 1 - nx * nx * 0.4 - Math.max(0, nz) * 0.35) * 0.009

        const s = scaleRange[0] + rand() * (scaleRange[1] - scaleRange[0])
        euler.set(rand() * Math.PI, rand() * Math.PI * 2, rand() * Math.PI)
        pieces.push({
          x,
          z,
          embedY: embedRange[0] + rand() * (embedRange[1] - embedRange[0]) + mound,
          colMinY: col.minY,
          colMaxY: col.maxY,
          baseScale: new THREE.Vector3(
            s * (0.85 + rand() * 0.42),
            s * (0.68 + rand() * 0.4),
            s * (0.85 + rand() * 0.38)
          ),
          quat: new THREE.Quaternion().setFromEuler(euler),
        })
        colors.push(palette[Math.floor(rand() * palette.length)])
        hslJitters.push([(rand() - 0.5) * 0.03, (rand() - 0.5) * 0.05, (rand() - 0.5) * 0.07])
      }
      return { pieces, colors, hslJitters }
    }

    return {
      paper: build(
        88,
        20261227,
        ['#e8e3d5', '#dcd5c4', '#cfc7b5', '#e3e6e1', '#d6ccba'],
        [0.017, 0.030],
        [-0.008, 0.013],
        0.028
      ),
      cardboard: build(
        64,
        20264099,
        ['#a8835b', '#b8946c', '#93704b', '#c2a27d', '#876542'],
        [0.030, 0.054],
        [-0.007, 0.011],
        0.034
      ),
      packaging: build(
        72,
        20267711,
        ['#2f3632', '#3c4540', '#58725a', '#9eb2b8', '#c8b087', '#d8dcd7'],
        [0.021, 0.038],
        [-0.009, 0.012],
        0.030
      ),
    }
  }, [bounds, heightMap])

  // Assign static instance colors once
  useEffect(() => {
    const color = new THREE.Color()
    const applyColors = (mesh: THREE.InstancedMesh | null, layer: typeof layers.paper) => {
      if (!mesh) return
      layer.pieces.forEach((_, i) => {
        color.set(layer.colors[i])
        const [h, s, l] = layer.hslJitters[i]
        color.offsetHSL(h, s, l)
        mesh.setColorAt(i, color)
      })
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
    applyColors(paperRef.current, layers.paper)
    applyColors(cardboardRef.current, layers.cardboard)
    applyColors(packagingRef.current, layers.packaging)
  }, [layers])

  // Reusable scratch objects (zero per-frame GC allocations)
  const updateLayer = useMemo(() => {
    const mat = new THREE.Matrix4()
    const pos = new THREE.Vector3()
    const scl = new THREE.Vector3()

    const applyMesh = (mesh: THREE.InstancedMesh | null, pieces: AccumulationPiece[], clipY: number) => {
      if (!mesh) return
      let anyVisible = false
      for (let i = 0; i < pieces.length; i++) {
        const p = pieces[i]
        // Sit proudly across the clipped seam wherever real garbage exists underneath,
        // and only tuck/hide once clipY passes above that column's actual bag/box crest.
        const depthBelowTop = p.colMaxY - clipY
        const heightAboveBottom = clipY - p.colMinY

        if (depthBelowTop <= -0.006 || heightAboveBottom <= -0.006 || clipY <= bounds.floorY + 0.004) {
          scl.set(0, 0, 0)
          pos.set(p.x, bounds.floorY - 0.1, p.z)
        } else {
          // Stay at full proud scale right up to the cut crest, then taper tightly over 2.0 cm
          const topFade = Math.min(1, (depthBelowTop + 0.006) / 0.020)
          const bottomFade = Math.min(1, (heightAboveBottom + 0.006) / 0.018)
          const floorFade = Math.min(1, (clipY - bounds.floorY - 0.004) / 0.020)
          const factor = topFade * bottomFade * floorFade
          anyVisible = true
          // Keep pieces seated visibly ON the seam without ever floating detached above the local pile top
          const y = Math.min(clipY + p.embedY, p.colMaxY + 0.004, bounds.ceilingY - 0.012)
          pos.set(p.x, Math.max(bounds.floorY + 0.004, y), p.z)
          scl.copy(p.baseScale).multiplyScalar(factor)
        }
        mat.compose(pos, p.quat, scl)
        mesh.setMatrixAt(i, mat)
      }
      mesh.instanceMatrix.needsUpdate = true
      mesh.visible = anyVisible
    }

    return (clipY: number, show: boolean) => {
      if (!groupRef.current) return
      if (!show) {
        groupRef.current.visible = false
        return
      }
      groupRef.current.visible = true
      applyMesh(paperRef.current, layers.paper.pieces, clipY)
      applyMesh(cardboardRef.current, layers.cardboard.pieces, clipY)
      applyMesh(packagingRef.current, layers.packaging.pieces, clipY)
    }
  }, [layers, bounds.floorY])

  useEffect(() => {
    controllerRef.current = { update: updateLayer }
    updateLayer(initialClipY, visible)
    return () => {
      controllerRef.current = null
    }
  }, [controllerRef, updateLayer, initialClipY, visible])

  return (
    <group ref={groupRef} name="civiclens-fill-accumulation" visible={visible}>
      <instancedMesh
        ref={paperRef}
        args={[resources.paperGeo, resources.paperMat, layers.paper.pieces.length]}
        castShadow
        receiveShadow
        frustumCulled={false}
        renderOrder={1}
      />
      <instancedMesh
        ref={cardboardRef}
        args={[resources.cardboardGeo, resources.cardboardMat, layers.cardboard.pieces.length]}
        castShadow
        receiveShadow
        frustumCulled={false}
        renderOrder={1}
      />
      <instancedMesh
        ref={packagingRef}
        args={[resources.packagingGeo, resources.packagingMat, layers.packaging.pieces.length]}
        castShadow
        receiveShadow
        frustumCulled={false}
        renderOrder={1}
      />
    </group>
  )
}

function ContainerGlassPane({ bounds }: { bounds: ContainerBounds }) {
  const width = bounds.maxX - bounds.minX
  const height = bounds.ceilingY - bounds.floorY
  const centerX = (bounds.minX + bounds.maxX) / 2
  const centerY = (bounds.floorY + bounds.ceilingY) / 2
  const frameThickness = 0.011
  const frameDepth = 0.008

  return (
    <group name="civiclens-container-glass" position={[centerX, centerY, bounds.glassZ]}>
      <mesh renderOrder={3}>
        <planeGeometry args={[width, height]} />
        <meshPhysicalMaterial
          color="#35ad5e"
          transparent
          opacity={0.16}
          roughness={0.12}
          metalness={0.04}
          clearcoat={0.85}
          clearcoatRoughness={0.1}
          reflectivity={0.6}
          depthWrite={false}
          side={THREE.FrontSide}
        />
      </mesh>

      <mesh position={[-width * 0.16, 0, 0.001]} renderOrder={4}>
        <planeGeometry args={[width * 0.2, height * 0.95]} />
        <meshBasicMaterial
          color="#e2f7e8"
          transparent
          opacity={0.09}
          depthWrite={false}
          side={THREE.FrontSide}
        />
      </mesh>

      <mesh position={[0, height / 2, 0.002]}>
        <boxGeometry args={[width + frameThickness * 2, frameThickness, frameDepth]} />
        <meshStandardMaterial color="#1f6d3d" roughness={0.45} metalness={0.25} />
      </mesh>
      <mesh position={[0, -height / 2, 0.002]}>
        <boxGeometry args={[width + frameThickness * 2, frameThickness, frameDepth]} />
        <meshStandardMaterial color="#1f6d3d" roughness={0.45} metalness={0.25} />
      </mesh>
      <mesh position={[-width / 2, 0, 0.002]}>
        <boxGeometry args={[frameThickness, height, frameDepth]} />
        <meshStandardMaterial color="#1f6d3d" roughness={0.45} metalness={0.25} />
      </mesh>
      <mesh position={[width / 2, 0, 0.002]}>
        <boxGeometry args={[frameThickness, height, frameDepth]} />
        <meshStandardMaterial color="#1f6d3d" roughness={0.45} metalness={0.25} />
      </mesh>
    </group>
  )
}

interface FillAnimState {
  from: number
  to: number
  current: number
  startTimeMs: number
  durationMs: number
  useInOut: boolean
}

interface TruckAssemblyProps {
  truckModelUrl: string
  garbageModelUrl: string
  fillPercentage: number
  onDisplayFillChange?: (displayFill: number) => void
  showGlassOverlay: boolean
  showAccumulationLayer: boolean
  bounds: ContainerBounds
  onInspect?: (report: TruckInspectionReport) => void
  onBoundsReady?: (size: THREE.Vector3) => void
}

function TruckAssembly({
  truckModelUrl,
  garbageModelUrl,
  fillPercentage,
  onDisplayFillChange,
  showGlassOverlay,
  showAccumulationLayer,
  bounds,
  onInspect,
  onBoundsReady,
}: TruckAssemblyProps) {
  const truckGltf = useGLTF(truckModelUrl, false, false, extendWithMeshopt)
  const garbageGltf = useGLTF(garbageModelUrl, false, false, extendWithMeshopt)
  const { gl } = useThree()

  const garbageRef = useRef<THREE.Group>(null)
  const accumulationControllerRef = useRef<AccumulationController | null>(null)
  const inspectSentRef = useRef(false)
  const lastReportedFillRef = useRef<number>(-1)

  const clampedTarget = Math.max(0, Math.min(100, fillPercentage))

  const animRef = useRef<FillAnimState>({
    from: clampedTarget,
    to: clampedTarget,
    current: clampedTarget,
    startTimeMs: performance.now(),
    durationMs: 0,
    useInOut: false,
  })

  useEffect(() => {
    gl.localClippingEnabled = true
  }, [gl])

  // Stationary empty truck aligned so wheels rest flush on y = 0, centered on X and Z
  const truckData = useMemo(() => {
    const clone = truckGltf.scene.clone(true)
    const maxAnisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy())
    tuneMaterials(clone, maxAnisotropy, false)

    clone.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(clone)
    const center = new THREE.Vector3()
    const size = new THREE.Vector3()
    box.getCenter(center)
    box.getSize(size)

    const offset = new THREE.Vector3(-center.x, -box.min.y, -center.z)
    return { scene: clone, offset, size }
  }, [truckGltf.scene, gl])

  // Uniformly scaled garbage pile seated on the container floor (zero vertical distortion)
  const garbageData = useMemo(() => {
    const clone = garbageGltf.scene.clone(true)
    const maxAnisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy())
    tuneMaterials(clone, maxAnisotropy, true)

    clone.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(clone)
    const center = new THREE.Vector3()
    const size = new THREE.Vector3()
    box.getCenter(center)
    box.getSize(size)

    const containerWidth = bounds.maxX - bounds.minX
    const containerHeight = bounds.ceilingY - bounds.floorY
    const containerDepth = bounds.frontZ - bounds.backZ

    const uniformScale = Math.min((containerHeight * 0.94) / size.y, (containerDepth * 0.94) / size.z)
    const scaledHeight = size.y * uniformScale

    const containerCenterX = (bounds.minX + bounds.maxX) / 2
    const containerCenterZ = (bounds.backZ + bounds.frontZ) / 2

    const position = new THREE.Vector3(
      containerCenterX - center.x * uniformScale,
      bounds.floorY - box.min.y * uniformScale,
      containerCenterZ - center.z * uniformScale
    )

    const materials: THREE.MeshStandardMaterial[] = []
    clone.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        mats.forEach((m) => materials.push(m as THREE.MeshStandardMaterial))
      }
    })

    const heightMap = buildGarbageHeightMap(clone, position, uniformScale, bounds)

    return {
      scene: clone,
      position,
      uniformScale,
      scaledHeight: Math.min(scaledHeight, containerHeight),
      containerWidth,
      materials,
      heightMap,
    }
  }, [garbageGltf.scene, gl, bounds])

  // Six clipping planes keep garbage strictly inside the container cavity and control fill height
  const clipPlanes = useMemo(() => {
    const topFillPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), bounds.floorY)
    const leftWall = new THREE.Plane(new THREE.Vector3(1, 0, 0), -bounds.minX)
    const rightWall = new THREE.Plane(new THREE.Vector3(-1, 0, 0), bounds.maxX)
    const backWall = new THREE.Plane(new THREE.Vector3(0, 0, 1), -bounds.backZ)
    const frontWall = new THREE.Plane(new THREE.Vector3(0, 0, -1), bounds.frontZ)
    const floorWall = new THREE.Plane(new THREE.Vector3(0, 1, 0), -bounds.floorY + 0.002)
    return {
      topFillPlane,
      wallsOnly: [leftWall, rightWall, backWall, frontWall, floorWall],
      all: [topFillPlane, leftWall, rightWall, backWall, frontWall, floorWall],
    }
  }, [bounds])

  // Attach clipping planes exclusively to the garbage materials (never the truck)
  useEffect(() => {
    garbageData.materials.forEach((mat) => {
      mat.clippingPlanes = clipPlanes.all
      mat.clipShadows = true
      mat.needsUpdate = true
    })
    return () => {
      garbageData.materials.forEach((mat) => {
        mat.clippingPlanes = null
      })
    }
  }, [garbageData.materials, clipPlanes])

  useEffect(() => {
    return () => {
      garbageData.materials.forEach((mat) => mat.dispose())
    }
  }, [garbageData])

  // Smoothly retarget any ongoing fill animation without jumps or conflicts
  useEffect(() => {
    const anim = animRef.current
    if (Math.abs(clampedTarget - anim.to) < 0.001) return

    const delta = Math.abs(clampedTarget - anim.current)
    const isLargeJump = delta > 8
    anim.from = anim.current
    anim.to = clampedTarget
    anim.startTimeMs = performance.now()
    anim.durationMs = isLargeJump ? Math.min(920, Math.max(380, 220 + delta * 6.8)) : 165
    anim.useInOut = isLargeJump
  }, [clampedTarget])

  // Apply initial plane & accumulation positions on mount / bounds change
  const applyFillVisuals = useCallback(
    (fill: number) => {
      const clipY = bounds.floorY + (fill / 100) * garbageData.scaledHeight
      clipPlanes.topFillPlane.constant = clipY

      if (garbageRef.current) {
        garbageRef.current.visible = fill > 0.15
      }

      accumulationControllerRef.current?.update(clipY, showAccumulationLayer && fill > 0.4)

      const rounded = Math.round(fill)
      if (onDisplayFillChange && rounded !== lastReportedFillRef.current) {
        lastReportedFillRef.current = rounded
        onDisplayFillChange(rounded)
      }
    },
    [bounds, garbageData.scaledHeight, clipPlanes, showAccumulationLayer, onDisplayFillChange]
  )

  useEffect(() => {
    applyFillVisuals(animRef.current.current)
  }, [applyFillVisuals])

  useFrame(() => {
    const anim = animRef.current
    if (anim.durationMs > 0) {
      const elapsed = performance.now() - anim.startTimeMs
      const rawT = Math.max(0, Math.min(1, elapsed / anim.durationMs))
      const easedT = anim.useInOut ? easeInOutCubic(rawT) : easeOutCubic(rawT)
      anim.current = anim.from + (anim.to - anim.from) * easedT
      if (rawT >= 1) {
        anim.current = anim.to
        anim.durationMs = 0
      }
      applyFillVisuals(anim.current)
    }
  })

  useEffect(() => {
    onBoundsReady?.(truckData.size)
    if (onInspect && !inspectSentRef.current) {
      inspectSentRef.current = true
      const truckSummary = summarizeAsset(truckModelUrl, truckData.scene)
      const garbageSummary = summarizeAsset(garbageModelUrl, garbageData.scene)
      const clipHeightY = bounds.floorY + (clampedTarget / 100) * garbageData.scaledHeight
      onInspect({
        truck: truckSummary,
        garbage: garbageSummary,
        fillPercentage: clampedTarget,
        clipHeightY: Number(clipHeightY.toFixed(4)),
        containerInterior: {
          minX: bounds.minX,
          maxX: bounds.maxX,
          floorY: bounds.floorY,
          ceilingY: bounds.ceilingY,
          backZ: bounds.backZ,
          frontZ: bounds.frontZ,
        },
      })
    }
  }, [truckData, garbageData, truckModelUrl, garbageModelUrl, bounds, clampedTarget, onBoundsReady, onInspect])

  return (
    <group name="civiclens-truck-assembly">
      {/* Stationary empty truck */}
      <primitive
        object={truckData.scene}
        position={[truckData.offset.x, truckData.offset.y, truckData.offset.z]}
      />

      {/* Independently controllable garbage load clipped cleanly inside the container */}
      <group ref={garbageRef} visible={clampedTarget > 0.15}>
        <primitive
          object={garbageData.scene}
          position={[garbageData.position.x, garbageData.position.y, garbageData.position.z]}
          scale={garbageData.uniformScale}
        />
      </group>

      {/* Heightmap-anchored accumulation layer visible only at active clipping intersections */}
      <FillSurfaceAccumulation
        bounds={bounds}
        heightMap={garbageData.heightMap}
        wallClipPlanes={clipPlanes.wallsOnly}
        controllerRef={accumulationControllerRef}
        initialClipY={bounds.floorY + (clampedTarget / 100) * garbageData.scaledHeight}
        visible={showAccumulationLayer && clampedTarget > 0.4}
      />

      {/* Optional translucent green acrylic viewing window over the open cutaway */}
      {showGlassOverlay && <ContainerGlassPane bounds={bounds} />}
    </group>
  )
}

interface CameraRigProps {
  controlsRef: React.RefObject<OrbitControlsImpl | null>
  target: THREE.Vector3
  defaultPosition: THREE.Vector3
  resetToken: number
  isInteracting: boolean
}

function CameraRig({ controlsRef, target, defaultPosition, resetToken, isInteracting }: CameraRigProps) {
  const { camera } = useThree()
  const needsResetRef = useRef(false)
  const initializedRef = useRef(false)

  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true
      camera.position.copy(defaultPosition)
      camera.lookAt(target)
      if (controlsRef.current) {
        controlsRef.current.target.copy(target)
        controlsRef.current.update()
      }
    }
  }, [camera, controlsRef, defaultPosition, target])

  useEffect(() => {
    if (resetToken > 0) needsResetRef.current = true
  }, [resetToken])

  useFrame((_, delta) => {
    if (isInteracting) {
      needsResetRef.current = false
      return
    }
    if (needsResetRef.current && controlsRef.current) {
      const lerpAlpha = 1 - Math.exp(-delta * 6)
      camera.position.lerp(defaultPosition, lerpAlpha)
      controlsRef.current.target.lerp(target, lerpAlpha)
      controlsRef.current.update()
      if (camera.position.distanceTo(defaultPosition) < 0.01) {
        camera.position.copy(defaultPosition)
        controlsRef.current.target.copy(target)
        controlsRef.current.update()
        needsResetRef.current = false
      }
    }
  })

  return null
}

function LoadingOverlay({ active, progress, label }: { active: boolean; progress: number; label?: string }) {
  if (!active) return null
  const pct = Math.max(0, Math.min(100, Math.round(progress)))
  return (
    <div className="truck3d-loading" role="status" aria-live="polite">
      <div className="truck3d-spinner" aria-hidden="true" />
      <div className="truck3d-loading-copy">
        <strong>{label || 'Loading optimized 3D truck & garbage models…'}</strong>
        <span>{pct > 0 ? `${pct}% downloaded` : 'Initializing WebGL scene'}</span>
      </div>
      <div className="truck3d-progress-track" aria-hidden="true">
        <div className="truck3d-progress-fill" style={{ width: `${Math.max(8, pct)}%` }} />
      </div>
    </div>
  )
}

function ProgressBridge({ onProgressChange }: { onProgressChange: (active: boolean, progress: number) => void }) {
  const { active, progress } = useProgress()
  useEffect(() => {
    onProgressChange(active, progress)
  }, [active, progress, onProgressChange])
  return null
}

export default function GarbageTruck3D({
  truckModelUrl = DEFAULT_TRUCK_MODEL_URL,
  garbageModelUrl = DEFAULT_GARBAGE_MODEL_URL,
  fillPercentage = 50,
  onDisplayFillChange,
  showGlassOverlay = true,
  showAccumulationLayer = true,
  containerBounds,
  height = 380,
  onInspect,
  interactive = true,
  showControls = true,
  backgroundColor = '#ffffff',
  cameraDistanceScale = 1,
  className = '',
  ariaLabel = 'Interactive 3D garbage truck showing progressive waste fill level',
}: GarbageTruck3DProps) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null)
  const [bounds, setBounds] = useState<THREE.Vector3>(() => new THREE.Vector3(1.903, 0.804, 0.685))
  const [loading, setLoading] = useState<{ active: boolean; progress: number }>({
    active: true,
    progress: 0,
  })
  const [modelReady, setModelReady] = useState(false)
  const [resetToken, setResetToken] = useState(0)
  const [isInteracting, setIsInteracting] = useState(false)
  const [retryKey, setRetryKey] = useState(0)
  const [webglLost, setWebglLost] = useState(false)

  const mergedContainer = useMemo<ContainerBounds>(
    () => ({ ...DEFAULT_CONTAINER_BOUNDS, ...containerBounds }),
    [containerBounds]
  )

  const target = useMemo(() => new THREE.Vector3(0, bounds.y * 0.48, 0), [bounds.y])

  const defaultCameraPos = useMemo(() => {
    const fovRad = THREE.MathUtils.degToRad(30)
    const maxW = bounds.x * 1.12
    const maxH = bounds.y * 1.24
    const distH = maxH / (2 * Math.tan(fovRad / 2))
    const assumedAspect = 2.15
    const distW = maxW / (2 * Math.tan(fovRad / 2) * assumedAspect)
    const distance = Math.max(distH, distW, 2.05) * cameraDistanceScale
    return new THREE.Vector3(0, bounds.y * 0.51, distance)
  }, [bounds, cameraDistanceScale])

  const handleBoundsReady = useCallback((size: THREE.Vector3) => {
    setBounds((prev) => (prev.distanceTo(size) > 0.001 ? size.clone() : prev))
    setModelReady(true)
  }, [])

  const handleProgress = useCallback((active: boolean, progress: number) => {
    setLoading({ active, progress })
  }, [])

  return (
    <div
      className={`truck3d-wrapper ${className}`.trim()}
      style={{
        height: typeof height === 'number' ? `${height}px` : height,
        backgroundColor,
      }}
      aria-label={ariaLabel}
    >
      <TruckErrorBoundary
        onReset={() => {
          setModelReady(false)
          setWebglLost(false)
          setRetryKey((k) => k + 1)
        }}
      >
        {webglLost ? (
          <div className="truck3d-status truck3d-error" role="alert">
            <strong>WebGL context lost</strong>
            <span>Your browser paused the 3D renderer. Click retry to restore it.</span>
            <button type="button" className="truck3d-btn" onClick={() => setRetryKey((k) => k + 1)}>
              Restore 3D view
            </button>
          </div>
        ) : (
          <Canvas
            key={retryKey}
            shadows="percentage"
            dpr={[1, 2]}
            camera={{ fov: 30, near: 0.05, far: 40, position: [0, 0.44, 2.5] }}
            gl={{
              antialias: true,
              localClippingEnabled: true,
              toneMapping: THREE.ACESFilmicToneMapping,
              toneMappingExposure: 1.05,
              outputColorSpace: THREE.SRGBColorSpace,
            }}
            onCreated={({ gl }) => {
              gl.localClippingEnabled = true
              const canvas = gl.domElement
              const onLost = (e: Event) => {
                e.preventDefault()
                setWebglLost(true)
              }
              const onRestored = () => setWebglLost(false)
              canvas.addEventListener('webglcontextlost', onLost, false)
              canvas.addEventListener('webglcontextrestored', onRestored, false)
            }}
            onDoubleClick={() => setResetToken((t) => t + 1)}
          >
            <color attach="background" args={[backgroundColor]} />

            <hemisphereLight args={['#ffffff', '#c8d6cc', 0.95]} />
            <directionalLight
              position={[3.2, 5.2, 4.6]}
              intensity={2.15}
              castShadow
              shadow-mapSize={[2048, 2048]}
              shadow-camera-near={0.5}
              shadow-camera-far={16}
              shadow-camera-left={-1.8}
              shadow-camera-right={1.8}
              shadow-camera-top={1.6}
              shadow-camera-bottom={-1.0}
              shadow-bias={-0.0004}
              shadow-normalBias={0.025}
              shadow-radius={3}
            />
            <directionalLight position={[-3.5, 2.4, 2.2]} intensity={0.8} color="#eef6ff" />
            <directionalLight position={[0.2, 1.0, 3.8]} intensity={0.55} color="#fffdf7" />
            <directionalLight position={[0.4, 2.2, -4.0]} intensity={0.55} color="#e8f5ec" />

            <Environment resolution={256} frames={1}>
              <Lightformer
                form="rect"
                intensity={1.6}
                position={[0, 6, 3]}
                rotation={[Math.PI / 2.2, 0, 0]}
                scale={[12, 6, 1]}
                color="#ffffff"
              />
              <Lightformer
                form="rect"
                intensity={0.9}
                position={[-6, 2.5, 2]}
                rotation={[0, Math.PI / 2, 0]}
                scale={[6, 4, 1]}
                color="#e9f3ff"
              />
              <Lightformer
                form="rect"
                intensity={0.85}
                position={[6, 2.5, 2]}
                rotation={[0, -Math.PI / 2, 0]}
                scale={[6, 4, 1]}
                color="#f4fff7"
              />
              <Lightformer
                form="ring"
                intensity={0.6}
                position={[0, -3, 0]}
                rotation={[-Math.PI / 2, 0, 0]}
                scale={10}
                color="#c7d4ca"
              />
            </Environment>

            <Suspense fallback={null}>
              <TruckAssembly
                truckModelUrl={truckModelUrl}
                garbageModelUrl={garbageModelUrl}
                fillPercentage={fillPercentage}
                onDisplayFillChange={onDisplayFillChange}
                showGlassOverlay={showGlassOverlay}
                showAccumulationLayer={showAccumulationLayer}
                bounds={mergedContainer}
                onInspect={onInspect}
                onBoundsReady={handleBoundsReady}
              />
            </Suspense>

            <ContactShadows
              position={[0, 0.002, 0]}
              opacity={0.42}
              scale={4.2}
              blur={1.9}
              far={1.4}
              resolution={512}
              color="#1c2f23"
            />

            <OrbitControls
              ref={controlsRef}
              makeDefault
              enabled={interactive}
              enablePan={false}
              enableDamping
              dampingFactor={0.07}
              minDistance={1.35}
              maxDistance={4.2}
              minPolarAngle={Math.PI * 0.28}
              maxPolarAngle={Math.PI * 0.51}
              minAzimuthAngle={-Math.PI * 0.48}
              maxAzimuthAngle={Math.PI * 0.48}
              rotateSpeed={0.55}
              zoomSpeed={0.6}
              onStart={() => setIsInteracting(true)}
              onEnd={() => setIsInteracting(false)}
            />

            <CameraRig
              controlsRef={controlsRef}
              target={target}
              defaultPosition={defaultCameraPos}
              resetToken={resetToken}
              isInteracting={isInteracting}
            />

            <ProgressBridge onProgressChange={handleProgress} />
          </Canvas>
        )}
      </TruckErrorBoundary>

      <LoadingOverlay active={!modelReady || loading.active} progress={loading.progress} />

      {showControls && modelReady && (
        <div className="truck3d-controls">
          <span className="truck3d-hint">Drag to inspect · Double-click to reset</span>
          <button
            type="button"
            className="truck3d-btn"
            onClick={() => setResetToken((t) => t + 1)}
          >
            Reset side view
          </button>
        </div>
      )}
    </div>
  )
}

export function preloadGarbageTruck(
  truckModelUrl = DEFAULT_TRUCK_MODEL_URL,
  garbageModelUrl = DEFAULT_GARBAGE_MODEL_URL
) {
  useGLTF.preload(truckModelUrl, false, false, extendWithMeshopt)
  useGLTF.preload(garbageModelUrl, false, false, extendWithMeshopt)
}
