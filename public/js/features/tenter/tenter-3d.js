const MODEL_URL = '/models/tenter_concept.glb';
const THREE_VERSION = '0.180.0';

const viewer = document.getElementById('tenter-3d-viewer');
const stage = document.getElementById('tenter-3d-stage');
const resetButton = document.getElementById('tenter-3d-reset');
const t = (source) => window.AppI18n?.t?.(source) || source;

let viewerState;
let modulePromise;
let lastTrigger;

function loadThreeModules() {
    if (!modulePromise) {
        // esm.sh rewrites Three's addon imports so OrbitControls and GLTFLoader
        // can be loaded lazily without adding a build dependency to this app.
        const base = `https://esm.sh/three@${THREE_VERSION}`;
        modulePromise = Promise.all([
            import(`${base}/build/three.module.js`),
            import(`${base}/examples/jsm/controls/OrbitControls.js`),
            import(`${base}/examples/jsm/loaders/GLTFLoader.js`)
        ]);
    }
    return modulePromise;
}

function showLoading(message) {
    stage?.replaceChildren(
        Object.assign(document.createElement('div'), {
            className: 'tenter-3d-loading',
            textContent: message
        })
    );
}

function disposeObject(object, THREE) {
    object.traverse((child) => {
        if (!child.isMesh && !child.isLineSegments) return;
        child.geometry?.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((material) => {
            if (!material) return;
            Object.values(material).forEach((value) => value?.isTexture && value.dispose());
            material.dispose();
        });
    });
    THREE.Cache.clear();
}

function applyIndustrialFinish(model, THREE) {
    const finishedMaterials = new Set();
    const fabricMaterials = new Set();
    // The GLB groups the two fabric surfaces under its named Fabric node.
    model.getObjectByName('Fabric')?.traverse((child) => {
        if (!child.isMesh) return;
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((material) => fabricMaterials.add(material));
    });
    const edgeGeometries = new Map();
    const edgeMaterial = new THREE.LineBasicMaterial({ color: 0x565e60 });
    const meshes = [];
    model.traverse((child) => {
        if (child.isMesh && child.material) meshes.push(child);
    });
    meshes.forEach((child) => {
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((material) => {
            if (finishedMaterials.has(material)) return;
            finishedMaterials.add(material);
            if (material.color) {
                // Preserve separation between panels, hardware and dark inserts.
                const brightness = Math.max(material.color.r, material.color.g, material.color.b);
                const machineColor =
                    brightness > 0.8 ? 0xd0d2cf : brightness > 0.4 ? 0xb8bfbe : 0x7c8585;
                material.color.set(fabricMaterials.has(material) ? 0xffffff : machineColor);
            }
            if ('roughness' in material) material.roughness = 1;
            if ('metalness' in material) material.metalness = 0;
            material.polygonOffset = true;
            material.polygonOffsetFactor = 1;
            material.polygonOffsetUnits = 1;
        });
        // Draw structural edges, suppressing triangulation on flat surfaces.
        if (!edgeGeometries.has(child.geometry)) {
            edgeGeometries.set(child.geometry, new THREE.EdgesGeometry(child.geometry, 25));
        }
        child.add(new THREE.LineSegments(edgeGeometries.get(child.geometry), edgeMaterial));
    });
}

function resetView() {
    if (!viewerState) return;
    viewerState.camera.position.copy(viewerState.initialCameraPosition);
    viewerState.controls.target.copy(viewerState.initialTarget);
    viewerState.controls.update();
}

function closeViewer() {
    if (!viewer) return;
    viewer.hidden = true;
    if (!viewerState) return;
    viewerState.animationId && cancelAnimationFrame(viewerState.animationId);
    viewerState.observer?.disconnect();
    viewerState.controls.dispose();
    disposeObject(viewerState.model, viewerState.THREE);
    viewerState.renderer.dispose();
    viewerState.renderer.domElement.remove();
    viewerState = undefined;
    lastTrigger?.focus();
    lastTrigger = undefined;
}

async function openViewer() {
    if (!viewer || !stage || viewerState) return;
    viewer.hidden = false;
    showLoading(t('Loading 3D model…'));

    try {
        const [THREE, { OrbitControls }, { GLTFLoader }] = await loadThreeModules();
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setClearColor(0xf4f6f8, 1);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        stage.replaceChildren(renderer.domElement);

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0xf4f6f8);
        const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 1000);
        camera.position.set(5, 3.2, 5.5);
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;
        controls.minDistance = 1.5;
        controls.maxDistance = 25;

        // Lift shaded surfaces while keeping the key light directional for readable edges.
        scene.add(new THREE.HemisphereLight(0xffffff, 0x939592, 1.9));
        const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
        keyLight.position.set(5, 8, 6);
        scene.add(keyLight);
        const fillLight = new THREE.DirectionalLight(0xffffff, 1.2);
        fillLight.position.set(-5, 3, -4);
        scene.add(fillLight);
        const grid = new THREE.GridHelper(14, 28, 0xd0d7dd, 0xe4e8ec);
        grid.position.y = -1.1;
        scene.add(grid);

        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(MODEL_URL);
        const model = gltf.scene;
        applyIndustrialFinish(model, THREE);
        scene.add(model);

        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const maxSize = Math.max(size.x, size.y, size.z) || 1;
        model.position.sub(center);
        model.scale.setScalar(4 / maxSize);
        const scaledBox = new THREE.Box3().setFromObject(model);
        model.position.y -= scaledBox.min.y + 1.1;
        controls.target.set(0, 0.5, 0);
        controls.update();

        viewerState = {
            THREE,
            camera,
            controls,
            model,
            renderer,
            initialCameraPosition: camera.position.clone(),
            initialTarget: controls.target.clone(),
            animationId: undefined
        };

        const resize = () => {
            const { clientWidth, clientHeight } = stage;
            camera.aspect = clientWidth / Math.max(clientHeight, 1);
            camera.updateProjectionMatrix();
            renderer.setSize(clientWidth, clientHeight, false);
        };
        const observer = new ResizeObserver(resize);
        observer.observe(stage);
        viewerState.observer = observer;
        const render = () => {
            if (!viewerState) return;
            controls.update();
            renderer.render(scene, camera);
            viewerState.animationId = requestAnimationFrame(render);
        };
        resize();
        render();
    } catch (error) {
        console.error('[Tenter 3D] Unable to load model', error);
        showLoading(t('Unable to load the 3D model.'));
    }
}

document.addEventListener('click', (event) => {
    const trigger = event.target.closest?.('.tenter-3d-button');
    if (!trigger) return;
    lastTrigger = trigger;
    openViewer();
});
resetButton?.addEventListener('click', resetView);
viewer?.querySelectorAll('[data-tenter-3d-close]').forEach((element) => {
    element.addEventListener('click', closeViewer);
});
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && viewer && !viewer.hidden) closeViewer();
});
