// 각 구간을 OPFS의 지정된 위치에 쓴다. 작은 네트워크 청크마다 디스크 쓰기를 기다리지 않는다.
async function copy(response, file, start, end, advance) {
  const buffer = new Uint8Array(Math.min(end - start, 1024 * 1024));
  let position = start;
  let used = 0;
  for await (const chunk of response.body) {
    if (position + used + chunk.length > end) throw new Error('모델 데이터 초과');
    for (let offset = 0; offset < chunk.length;) {
      const count = Math.min(buffer.length - used, chunk.length - offset);
      buffer.set(chunk.subarray(offset, offset + count), used);
      offset += count;
      used += count;
      if (used === buffer.length || position + used === end) {
        await file.write({ type: 'write', position, data: buffer.subarray(0, used) });
        position += used;
        advance(used);
        used = 0;
      }
    }
  }
  if (position !== end) throw new Error('모델 데이터 부족');
}

export async function download(url, size, handle, progress) {
  const file = await handle.createWritable();
  let loaded = 0;
  let shown = -1;
  function advance(bytes) {
    loaded += bytes;
    const pct = Math.floor(loaded * 100 / size);
    if (pct > shown) progress(shown = pct);
  }

  const controller = new AbortController();
  const { signal } = controller;
  const step = Math.ceil(size / 4);
  async function part(start) {
    const end = Math.min(start + step, size);
    const range = `${start}-${end - 1}`;
    const res = await fetch(url, { headers: { Range: 'bytes=' + range }, signal });
    // 서버가 Range를 무시하면 첫 응답을 그대로 사용한다.
    if (start === 0 && res.status === 200) {
      await copy(res, file, 0, size, advance);
      return;
    }
    if (res.status !== 206 || res.headers.get('content-range') !== `bytes ${range}/${size}`) {
      throw new Error('모델 구간 응답 불일치');
    }
    const tasks = [copy(res, file, start, end, advance)];
    if (start === 0) {
      for (let next = step; next < size; next += step) tasks.push(part(next));
    }
    try {
      await Promise.all(tasks);
    } catch (error) {
      controller.abort();
      await Promise.allSettled(tasks);
      throw error;
    }
  }

  try {
    try {
      await part(0);
    } catch (error) {
      controller.abort();
      if (error instanceof DOMException) throw error;
      // 같은 임시 파일의 처음부터 전체를 덮어쓴 뒤에만 캐시에 반영한다.
      loaded = 0;
      shown = -1;
      const res = await fetch(url);
      if (res.status !== 200) throw new Error(`모델 다운로드 실패 (HTTP ${res.status})`);
      await copy(res, file, 0, size, advance);
    }
    await file.close();
  } catch (error) {
    await file.abort().catch(() => {});
    throw error;
  }
}
