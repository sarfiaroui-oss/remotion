import type {Pipeline} from './webgpu_wgsl_shader_compositor_schema';

// Shipped inside the Studio nonce script. Keep the function closed over its
// arguments so the source and bundled server execute identical browser code.
export async function preview(
	record: {id: string; payload: Pipeline},
	root: HTMLElement,
	signal: AbortSignal,
) {
	const p = record.payload,
		{width: w, height: h} = p;
	const frame = document.createElement('canvas');
	frame.width = w;
	frame.height = h;
	frame.style.maxWidth = '100%';
	frame.id = 'shaderFrame';
	const g = frame.getContext('2d', {willReadFrequently: true});
	if (!g) throw Error('A two-dimensional canvas is required.');
	const notice = document.createElement('p');
	notice.id = 'deviceStatus';
	notice.setAttribute('aria-live', 'polite');
	const input = document.createElement('input');
	input.type = 'file';
	input.accept = 'image/png,image/jpeg,image/webp';
	input.setAttribute('aria-label', 'Source frame');
	const controls = document.createElement('div');
	root.replaceChildren(frame, input, controls, notice);
	const size = w * h,
		bytes = size * 4;
	const source = new Uint32Array(size);
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			const r = Math.floor((255 * x) / w),
				b = Math.floor((255 * y) / h);
			source[y * w + x] = r | (((x ^ y) & 255) << 8) | (b << 16) | 0xff000000;
		}
	const ops = p.order.map((pass) => ({
		op:
			pass.effect === 'shade'
				? p.shaderIndex
				: pass.effect === 'copy'
					? 0
					: pass.effect === 'invert'
						? 2
						: 1,
		a: p.order.findIndex((s) => s.id === pass.dependsOn[0]),
		b: p.order.findIndex((s) => s.id === pass.dependsOn[1]),
	}));
	// Match unsigned WGSL division and truncation exactly. Separate the pointwise
	// stage from the spatial sample loop to avoid recomputing a pixel per tap.
	function cpu() {
		const tmp = new Uint32Array(size),
			out = new Uint32Array(size),
			regs = new Uint32Array(ops.length);
		for (let i = 0; i < size; i++) {
			for (let j = 0; j < ops.length; j++) {
				const {a, b, op} = ops[j];
				let c = (a < 0 ? source[i] : regs[a]) & 0xffffff;
				if (b >= 0) {
					const d = regs[b];
					c = (c & d) + (((c ^ d) & 0xfefefe) >>> 1);
				}
				regs[j] =
					op === 0
						? c
						: op === 1
							? ((c & 255) << 16) | (c & 0xff00) | (c >>> 16)
							: op === 2
								? 0xffffff - c
								: (c & 0xfefefe) >>> 1;
			}
			tmp[i] = regs[ops.length - 1];
		}
		const n = p.offsets.length;
		for (let i = 0; i < size; i++) {
			const x = i % w;
			let r = 0,
				green = 0,
				b = 0;
			for (let t = 0; t < n; t++) {
				const value =
					tmp[i - x + Math.max(0, Math.min(w - 1, x - p.offsets[t]))];
				r += value & 255;
				green += (value >>> 8) & 255;
				b += value >>> 16;
			}
			out[i] = (r / n) | ((green / n) << 8) | ((b / n) << 16) | 0xff000000;
		}
		return out;
	}
	let current: GPUDevice | null = null,
		active = 0;
	function dispose() {
		active++;
		current?.destroy();
		current = null;
	}
	const watch = new MutationObserver(() => {
		if (!frame.isConnected) {
			dispose();
			watch.disconnect();
		}
	});
	watch.observe(root, {childList: true});
	signal.addEventListener('abort', dispose, {once: true});
	function paint(
		data: Uint32Array<ArrayBuffer>,
		backend: string,
		start: number,
	) {
		if (!frame.isConnected || signal.aborted) return;
		g!.putImageData(
			new ImageData(new Uint8ClampedArray(data.buffer), w, h),
			0,
			0,
		);
		frame.dataset.backend = backend;
		notice.textContent =
			backend +
			' · ' +
			w +
			' × ' +
			h +
			' · ' +
			p.offsets.length +
			' samples · ' +
			(performance.now() - start).toFixed(1) +
			' ms';
	}
	function fallback(reason: string) {
		const start = performance.now();
		paint(cpu(), 'CPU', start);
		notice.textContent += ' · ' + reason;
	}
	async function render() {
		dispose();
		const token = active,
			start = performance.now();
		delete frame.dataset.backend;
		notice.textContent = 'Compiling WGSL…';
		const buffers: GPUBuffer[] = [];
		try {
			const adapter = await navigator.gpu?.requestAdapter();
			if (!adapter) throw Error('No WebGPU adapter');
			const device = await adapter.requestDevice();
			if (token !== active || !frame.isConnected) {
				device.destroy();
				return;
			}
			current = device;
			void device.lost.then((info) => {
				if (current === device && frame.isConnected) {
					current = null;
					active++;
					fallback('Device lost · ' + info.reason);
				}
			});
			if (
				bytes > device.limits.maxStorageBufferBindingSize ||
				bytes > device.limits.maxBufferSize
			)
				throw Error('Device buffer limit');
			device.pushErrorScope('validation');
			const module = device.createShaderModule({code: p.source});
			const diagnostics = await module.getCompilationInfo();
			const errors = diagnostics.messages.filter((m) => m.type === 'error');
			if (errors.length) throw Error(errors[0].message);
			const pipeline = await device.createComputePipelineAsync({
				layout: 'auto',
				compute: {module, entryPoint: 'main'},
			});
			const allocate = (usage: number) => {
				const buf = device.createBuffer({size: bytes, usage});
				buffers.push(buf);
				return buf;
			};
			const src = allocate(GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
			const dst = allocate(GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
			const read = allocate(GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
			device.queue.writeBuffer(src, 0, source);
			const group = device.createBindGroup({
				layout: pipeline.getBindGroupLayout(0),
				entries: [
					{binding: 0, resource: {buffer: src}},
					{binding: 1, resource: {buffer: dst}},
				],
			});
			const encoder = device.createCommandEncoder(),
				pass = encoder.beginComputePass();
			pass.setPipeline(pipeline);
			pass.setBindGroup(0, group);
			pass.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8));
			pass.end();
			encoder.copyBufferToBuffer(dst, 0, read, 0, bytes);
			device.queue.submit([encoder.finish()]);
			const error = await device.popErrorScope();
			if (error) throw Error(error.message);
			await read.mapAsync(GPUMapMode.READ);
			const pixels = new Uint32Array(read.getMappedRange().slice(0));
			read.unmap();
			if (token === active) paint(pixels, 'WebGPU', start);
		} catch (e) {
			if (token === active) {
				dispose();
				fallback(e instanceof Error ? e.message : 'Device unavailable');
			}
		} finally {
			for (const buffer of buffers) buffer.destroy();
		}
	}
	function button(label: string, action: () => void) {
		const b = document.createElement('button');
		b.textContent = label;
		b.onclick = action;
		controls.append(b);
	}
	button('Retry GPU', () => void render());
	button('Release GPU', () => {
		if (current) current.destroy();
		else fallback('CPU selected');
	});
	button('Compare pixels', () => {
		if (frame.dataset.backend !== 'WebGPU') {
			notice.textContent = 'A GPU frame is required for comparison.';
			return;
		}
		const ref = cpu(),
			display = new Uint32Array(g.getImageData(0, 0, w, h).data.buffer);
		let different = 0;
		for (let i = 0; i < size; i++) if (ref[i] !== display[i]) different++;
		notice.textContent = different + ' differing pixels of ' + size;
	});
	button('Export PNG', () =>
		frame.toBlob((blob) => {
			if (!blob) {
				notice.textContent = 'PNG encoding failed';
				return;
			}
			const a = document.createElement('a');
			a.href = URL.createObjectURL(blob);
			a.download = record.id + '.png';
			a.click();
			setTimeout(() => URL.revokeObjectURL(a.href), 1000);
		}, 'image/png'),
	);
	input.onchange = async () => {
		const file = input.files?.[0];
		if (!file) return;
		if (
			file.size > 16 * 1024 * 1024 ||
			!['image/png', 'image/webp', 'image/jpeg'].includes(file.type)
		) {
			notice.textContent = 'Choose a PNG, JPEG or WebP under 16 MiB.';
			return;
		}
		try {
			const image = await createImageBitmap(file, {
				resizeWidth: w,
				resizeHeight: h,
			});
			g.fillStyle = '#000';
			g.fillRect(0, 0, w, h);
			g.drawImage(image, 0, 0, w, h);
			image.close();
			source.set(new Uint32Array(g.getImageData(0, 0, w, h).data.buffer));
			await render();
		} catch {
			notice.textContent = 'Could not decode the source frame.';
		}
	};
	await render();
}
