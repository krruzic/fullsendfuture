// three.js with shorter ways through what it does for every draw (docs/handoff/perf3-D.md): the same calls to the graphics
// card in the same order, but answers it worked out for the last frame are remembered instead of worked out again. Done
// to its text as it is bundled: the package stays as installed, and node (the tests, the tools) sees the original.
// Every edit must find its place exactly once: a new three.js version that moved something stops the build here.
//   attributes      uploaded already: seen from the attribute itself, no map
//   vertex arrays   found through four nested maps by id, then compared attribute by attribute: remembered on the object
//   programs        25 questions whether a material needs another one: asked again only when an answer can have changed
//   state           the same material twice in a row sets nothing twice
//   the scene walk  meshes are asked about first, bare nodes not at all
import type { Plugin } from "vite";

type Edit = [what: string, from: string, to: string];

const CORE: Edit[] = [
  [
    "a geometry's set of attributes has a number",
    `		this.attributes[ name ] = attribute;

		return this;`,
    `		this.attributes[ name ] = attribute;
		this.__shape = ( this.__shape | 0 ) + 1;

		return this;`,
  ],
  [
    "... that also changes when one goes",
    `		delete this.attributes[ name ];

		return this;`,
    `		delete this.attributes[ name ];
		this.__shape = ( this.__shape | 0 ) + 1;

		return this;`,
  ],
];

const MAIN: Edit[] = [
  // ── attributes ──
  [
    "attribute: is it there already",
    `		if ( attribute.isInterleavedBufferAttribute ) attribute = attribute.data;

		if ( attribute.isGLBufferAttribute ) {`,
    `		if ( attribute.isInterleavedBufferAttribute ) attribute = attribute.data;

		if ( attribute.__in === buffers && attribute.__sent === attribute.version ) return;

		if ( attribute.isGLBufferAttribute ) {`,
  ],
  [
    "attribute: now it is",
    `			updateBuffer( data.buffer, attribute, bufferType );

			data.version = attribute.version;

		}

	}`,
    `			updateBuffer( data.buffer, attribute, bufferType );

			data.version = attribute.version;

		}

		attribute.__in = buffers;
		attribute.__sent = attribute.version;

	}`,
  ],
  [
    "attribute: gone",
    `			gl.deleteBuffer( data.buffer );

			buffers.delete( attribute );`,
    `			gl.deleteBuffer( data.buffer );

			buffers.delete( attribute );
			attribute.__in = undefined;`,
  ],
  [
    "geometry: once a frame",
    `		if ( updateMap.get( buffergeometry ) !== frame ) {

			geometries.update( buffergeometry );

			updateMap.set( buffergeometry, frame );

		}`,
    `		if ( buffergeometry.__at !== frame || buffergeometry.__by !== updateMap ) {

			geometries.update( buffergeometry );

			buffergeometry.__at = frame;
			buffergeometry.__by = updateMap;

		}`,
  ],

  // ── vertex arrays ──
  [
    "vertex array: the object's own",
    `		const state = getBindingState( object, geometry, program, material );

		if ( currentState !== state ) {`,
    `		const last = object.__vao;
		let state;

		if ( last !== undefined && last.age === age && last.geometry === geometry && last.program === program && material.wireframe !== true ) {

			state = last.state;

		} else {

			state = getBindingState( object, geometry, program, material );
			if ( material.wireframe !== true ) object.__vao = { state, geometry, program, age };

		}

		if ( currentState !== state ) {`,
  ],
  [
    "vertex array: as it was set up",
    `		updateBuffers = needsUpdate( object, geometry, program, index );

		if ( updateBuffers ) saveCache( object, geometry, program, index );`,
    `		if ( state.shape === undefined || state.shape !== geometry.__shape || state.index !== index || object.isInstancedMesh === true ) {

			updateBuffers = needsUpdate( object, geometry, program, index );

			if ( updateBuffers ) saveCache( object, geometry, program, index );

			state.shape = geometry.__shape;

		}`,
  ],
  [
    "vertex array: who remembers one that is deleted",
    `	const defaultState = createBindingState( null );
	let currentState = defaultState;`,
    `	const defaultState = createBindingState( null );
	let currentState = defaultState;
	let age = {};`,
  ],
  [
    "vertex array: deleted",
    `	function deleteVertexArrayObject( vao ) {
`,
    `	function deleteVertexArrayObject( vao ) {

		age = {};
`,
  ],

  // ── uniforms ──
  [
    "uniforms: the three every draw sets",
    `	setValue( gl, name, value, textures ) {

		const u = this.map[ name ];`,
    `	place( gl, object ) {

		let own = this.own;

		if ( own === undefined ) own = this.own = [ this.map.modelViewMatrix, this.map.normalMatrix, this.map.modelMatrix ];

		if ( own[ 0 ] !== undefined ) own[ 0 ].setValue( gl, object.modelViewMatrix );
		if ( own[ 1 ] !== undefined ) own[ 1 ].setValue( gl, object.normalMatrix );
		if ( own[ 2 ] !== undefined ) own[ 2 ].setValue( gl, object.matrixWorld );

	}

	setValue( gl, name, value, textures ) {

		const u = this.map[ name ];`,
  ],
  [
    "uniforms: set by them",
    `			p_uniforms.setValue( _gl, 'modelViewMatrix', object.modelViewMatrix );
			p_uniforms.setValue( _gl, 'normalMatrix', object.normalMatrix );
			p_uniforms.setValue( _gl, 'modelMatrix', object.matrixWorld );`,
    `			p_uniforms.place( _gl, object );`,
  ],

  // ── programs ──
  [
    "program: is it the one it had",
    `			const envMap = environments.get( material.envMap || environment, usePMREM );
			const vertexAlphas`,
    `			const materialProperties = properties.get( material );
			const lights = currentRenderState.state.lights;
			const known = object.__program;
			const grids = currentRenderState.state.lightProbeGridArray.length;
			let needsProgramChange = false;

			if ( ! ( known !== undefined && _clippingEnabled === false &&
				known.properties === materialProperties &&
				known.program === materialProperties.currentProgram &&
				known.version === material.version && materialProperties.__version === material.version &&
				( materialProperties.needsLights !== true || materialProperties.lightsStateVersion === lights.state.version ) &&
				known.geometry === geometry && known.shape === geometry.__shape &&
				known.fog === fog && ( material.fog !== true || materialProperties.fog === fog ) &&
				known.envMap === material.envMap && known.environment === environment && known.used === materialProperties.envMap &&
				known.colorSpace === colorSpace && known.toneMapping === ( _currentRenderTarget === null ? _this.toneMapping : -1 ) &&
				known.grids === grids ) ) {

			const envMap = environments.get( material.envMap || environment, usePMREM );
			const vertexAlphas`,
  ],
  [
    "program: (declared above)",
    `			const morphTargetsCount = ( morphAttribute !== undefined ) ? morphAttribute.length : 0;

			const materialProperties = properties.get( material );
			const lights = currentRenderState.state.lights;

			if ( _clippingEnabled === true ) {`,
    `			const morphTargetsCount = ( morphAttribute !== undefined ) ? morphAttribute.length : 0;

			if ( _clippingEnabled === true ) {`,
  ],
  [
    "program: (declared above, too)",
    `			let needsProgramChange = false;

			if ( material.version === materialProperties.__version ) {`,
    `			if ( material.version === materialProperties.__version ) {`,
  ],
  [
    "program: remember it",
    `				needsProgramChange = true;
				materialProperties.__version = material.version;

			}

			//

			let program = materialProperties.currentProgram;`,
    `				needsProgramChange = true;
				materialProperties.__version = material.version;

			}

			const env = material.envMap || environment;

			if ( needsProgramChange === false && _currentRenderTarget?.isXRRenderTarget !== true &&
				object.isInstancedMesh !== true && object.isBatchedMesh !== true && object.isSkinnedMesh !== true &&
				( ! env || env.mapping === CubeUVReflectionMapping ) ) {

				object.__program = {
					properties: materialProperties, program: materialProperties.currentProgram, version: material.version,
					geometry, shape: geometry.__shape, fog,
					envMap: material.envMap, environment, used: materialProperties.envMap,
					colorSpace, toneMapping: _currentRenderTarget === null ? _this.toneMapping : -1, grids
				};

			}

			}

			//

			let program = materialProperties.currentProgram;`,
  ],

  // ── state ──
  [
    "state: the same material again",
    `			const program = setProgram( camera, scene, geometry, material, object );

			state.setMaterial( material, frontFaceCW );`,
    `			const again = material.id === _currentMaterialId && material.version === _setVersion && frontFaceCW === _setCW;

			const program = setProgram( camera, scene, geometry, material, object );

			if ( again === false ) {

				state.setMaterial( material, frontFaceCW );
				_setVersion = material.version;
				_setCW = frontFaceCW;

			}`,
  ],
  [
    "state: what was set last",
    `		let _currentMaterialId = -1;`,
    `		let _currentMaterialId = -1;
		let _setVersion = -1;
		let _setCW = false;`,
  ],

  // ── the scene walk ──
  [
    "walk: a scene that is written out as a list (src/view/flat.ts)",
    `		function projectObject( object, camera, groupOrder, sortObjects ) {

			if ( object.visible === false ) return;
`,
    `		let _alone = false;
		let _projected = null;
		const _touch = ( object ) => objects.update( object );
		const _push = ( object, geometry, material, groupOrder, z ) => currentRenderList.push( object, geometry, material, groupOrder, z, null, _projected );
		const _ask = ( object, groupOrder ) => {

			_alone = true;
			projectObject( object, _projected, groupOrder, _this.sortObjects );
			_alone = false;

		};

		function projectObject( object, camera, groupOrder, sortObjects ) {

			if ( object.visible === false ) return;

			if ( object.__flat !== undefined && sortObjects === true && object.__flat.fresh ) {

				_projected = camera;
				object.__flat.project( camera, _frustum, _projScreenMatrix, _touch, _push, _ask );
				return;

			}
`,
  ],
  [
    "walk: one node of such a list",
    `			const children = object.children;

			for ( let i = 0, l = children.length; i < l; i ++ ) {

				projectObject( children[ i ], camera, groupOrder, sortObjects );`,
    `			if ( _alone === true ) return;

			const children = object.children;

			for ( let i = 0, l = children.length; i < l; i ++ ) {

				projectObject( children[ i ], camera, groupOrder, sortObjects );`,
  ],
  [
    "walk: bare nodes",
    `			const visible = object.layers.test( camera.layers );

			if ( visible ) {

				if ( object.isGroup ) {`,
    `			const visible = object.type !== 'Object3D' && object.layers.test( camera.layers );

			if ( visible ) {

				if ( object.isMesh === true && Array.isArray( object.material ) === false ) {

					if ( ! object.frustumCulled || object.intersectsFrustum( _frustum ) ) {

						const geometry = objects.update( object );
						const material = object.material;

						if ( material.visible ) {

							if ( sortObjects ) {

								if ( object.boundingSphere !== undefined ) {

									if ( object.boundingSphere === null ) object.computeBoundingSphere();
									_vector4.copy( object.boundingSphere.center );

								} else {

									if ( geometry.boundingSphere === null ) geometry.computeBoundingSphere();
									_vector4.copy( geometry.boundingSphere.center );

								}

								_vector4
									.applyMatrix4( object.matrixWorld )
									.applyMatrix4( _projScreenMatrix );

							}

							currentRenderList.push( object, geometry, material, groupOrder, _vector4.z, null, camera );

						}

					}

				} else if ( object.isGroup ) {`,
  ],
];

export function leaner(code: string, edits: Edit[]): string {
  for (const [what, from, to] of edits) {
    const at = code.indexOf(from);
    if (at < 0 || code.indexOf(from, at + 1) >= 0)
      throw new Error(`vite.three.ts: three.js has changed under "${what}": look at that edit again`);
    code = code.slice(0, at) + to + code.slice(at + from.length);
  }
  return code;
}

const transform = (code: string, id: string): { code: string; map: null } | null => {
  const file = id.replace(/\\/g, "/").split("?")[0];
  if (file.endsWith("/three/build/three.module.js")) return { code: leaner(code, MAIN), map: null };
  if (file.endsWith("/three/build/three.core.js")) return { code: leaner(code, CORE), map: null };
  return null;
};

/** For the build, and for the dev server's own bundling of packages. */
export function leanThree(): Plugin {
  // (its cache is renewed when a plugin's name changes)
  let h = 0;
  for (const c of JSON.stringify([CORE, MAIN])) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  return {
    name: "rush-lean-three",
    enforce: "pre",
    transform,
    config: () => ({
      optimizeDeps: { rolldownOptions: { plugins: [{ name: `rush-lean-three-${h >>> 0}`, transform }] } },
    }),
  };
}
