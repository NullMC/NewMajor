// Ruota un capo attorno all'asse z (gradi, "roll") per raddrizzarlo; scrive un glb non compresso da passare a optimize.mjs.
// Uso: node roll.mjs <in.glb> <out.glb> <rollDeg>
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { dequantize } from '@gltf-transform/functions'
await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
const [input, output, rollArg] = process.argv.slice(2)
const doc = await io.read(input)
await doc.transform(dequantize()) // posizioni e normali in float: optimize.mjs applica la rotazione ai vertici
const a = (Number(rollArg) * Math.PI) / 180
const scene = doc.getRoot().listScenes()[0]
const top = doc.createNode('roll').setRotation([0, 0, Math.sin(a / 2), Math.cos(a / 2)])
for (const c of scene.listChildren()) { scene.removeChild(c); top.addChild(c) }
scene.addChild(top)
for (const e of doc.getRoot().listExtensionsUsed()) if (['EXT_meshopt_compression', 'KHR_mesh_quantization'].includes(e.extensionName)) e.dispose()
await io.write(output, doc)
