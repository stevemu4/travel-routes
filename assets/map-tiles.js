/* Check HTTP status first: even a denied tile response can contain a valid PNG. */
window.attachTravelBasemap = function (L, map, mapElement) {
  const notice = document.createElement('div');
  notice.className = 'basemap-status';
  notice.hidden = true;
  notice.innerHTML = '<div role="status"><strong>底图暂时加载失败</strong><p>路线和地点仍可查看。当前连线仅作行程示意，请勿用于导航。</p></div><button type="button">重试底图</button>';
  mapElement.append(notice);
  for (const type of ['click', 'dblclick', 'mousedown', 'touchstart', 'wheel']) {
    notice.addEventListener(type, event => event.stopPropagation());
  }
  let activeLayer;
  function start() {
    if (activeLayer) map.removeLayer(activeLayer);
    notice.hidden = true;
    mapElement.classList.remove('basemap-failed');
    const layer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
      maxZoom: 18, updateWhenIdle: true, keepBuffer: 1,
    });
    activeLayer = layer;
    const dispose = new WeakMap();
    layer.createTile = function (coords, done) {
      const tile = document.createElement('img');
      tile.alt = '';
      tile.setAttribute('role', 'presentation');
      const controller = new AbortController();
      let objectUrl, settled = false, unloaded = false;
      const releaseUrl = () => {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      };
      const finish = error => {
        if (settled || unloaded) return;
        settled = true;
        clearTimeout(timer);
        releaseUrl();
        done(error, tile);
      };
      const timer = setTimeout(() => {
        controller.abort();
        finish(new Error('Tile request timed out'));
      }, 15000);
      dispose.set(tile, () => {
        unloaded = true;
        clearTimeout(timer);
        controller.abort();
        tile.onload = tile.onerror = null;
        releaseUrl();
        tile.removeAttribute('src');
      });
      tile.onload = () => finish(null);
      tile.onerror = () => finish(new Error('Tile image could not be decoded'));
      // Only disclose the website origin; retain the browser's ordinary HTTP cache.
      fetch(this.getTileUrl(coords), {
        referrerPolicy: 'origin', credentials: 'omit', mode: 'cors', signal: controller.signal,
      }).then(response => {
        if (!response.ok) throw new Error(`Tile HTTP ${response.status}`);
        if (!response.headers.get('content-type')?.startsWith('image/')) throw new Error('Tile response is not an image');
        return response.blob();
      }).then(blob => {
        if (unloaded || settled) return;
        objectUrl = URL.createObjectURL(blob);
        tile.src = objectUrl;
      }).catch(error => finish(error));
      return tile;
    };
    layer.on('tileunload', event => dispose.get(event.tile)?.());
    layer.on('tileerror', () => {
      // Avoid removing a layer in the middle of Leaflet's tile completion event.
      queueMicrotask(() => {
        if (activeLayer !== layer) return;
        activeLayer = null;
        map.removeLayer(layer);
        mapElement.classList.add('basemap-failed');
        notice.hidden = false;
      });
    });
    layer.addTo(map);
  }
  notice.querySelector('button').addEventListener('click', start);
  start();
};
