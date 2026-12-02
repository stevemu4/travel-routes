(() => {
  function start() {
    const $ = id => document.getElementById(id);
    const dialog = $('trip-share'), opener = $('sharebtn');
    if (!dialog || !opener || window.TRAVEL_GUEST) return;
    const choices = $('trip-export-routes'), options = $('trip-export-options');
    const download = $('trip-export-download'), status = $('trip-export-status');
    const share = $('share-link'), shareStatus = $('trip-share-status') || status, urlField = $('trip-share-url');
    const content = $('trip-share-content'), loading = $('trip-share-loading'), retry = $('trip-share-retry');
    let trip = null, routes = [], accountChanged = false;
    const shareLabel = navigator.share ? '分享网页链接' : '复制行程链接';
    if (share.firstElementChild?.getAttribute('aria-hidden') !== 'true' && share.firstElementChild) {
      share.firstElementChild.textContent = shareLabel;
    }
    function unavailable() {
      trip = null; routes = []; choices.replaceChildren(); reset();
      content.hidden = true; loading.hidden = false; retry.hidden = false;
      loading.textContent = '暂时无法读取行程，请检查网络和访问权限。';
    }
    function populate() {
      const current = window.TRIP;
      const state = current && window.TravelRoutes?.state?.(current.slug);
      if (accountChanged || !current?.slug || !window.TravelRoutes?.load || !window.TravelItineraryExport ||
          state?.denied || (window.travelRouteReady && !state?.online)) {
        unavailable();
        return;
      }
      trip = current;
      const catalogue = window.travelCatalog?.routes || window.TRAVEL_EXPORT_ROUTES || [];
      routes = catalogue.filter(item => !item.archived || item.slug === trip.slug);
      if (!routes.some(item => item.slug === trip.slug)) routes.unshift(trip);
      for (const route of routes) {
        const label = document.createElement('label'), input = document.createElement('input');
        const text = document.createElement('span'), title = document.createElement('strong'), dates = document.createElement('small');
        input.type = 'checkbox'; input.value = route.slug; input.checked = route.slug === trip.slug;
        title.textContent = route.title;
        dates.textContent = [route.year, [route.days[0]?.d,route.days.at(-1)?.d].filter(Boolean).join(' – '), route.days.length+' 天'].filter(Boolean).join(' · ');
        text.append(title,dates); label.append(input,text); choices.append(label);
      }
      options.hidden = routes.length === 1;
      content.hidden = false; loading.hidden = true; retry.hidden = true;
      reset();
    }
    const selected = () => {
      const values = new Set([...choices.querySelectorAll('input:checked')].map(input => input.value));
      return routes.filter(route => values.has(route.slug));
    };
    let version = 0, shareVersion = 0, busy = false;
    function updateButton() {
      const count = selected().length;
      download.disabled = busy || !count;
      download.textContent = busy ? '正在生成…' : count > 1 ? '下载 Excel（'+count+' 段旅程）' : '下载 Excel';
      download.setAttribute('aria-busy',String(busy));
    }
    function reset() {
      version++; shareVersion++; busy = false; share.disabled = !trip;
      status.textContent = ''; shareStatus.textContent = ''; delete share.dataset.copied;
      if (urlField) {urlField.value = ''; urlField.hidden = true;}
      updateButton();
    }
    updateButton();
    choices.addEventListener('change',() => {
      version++; busy = false; updateButton();
      status.textContent = selected().length ? '' : '选一段旅程即可下载。';
    });
    opener.addEventListener('click',() => {reset(); dialog.showModal();});
    opener.disabled = false;
    retry.onclick = () => location.reload();
    dialog.addEventListener('beforetoggle',event => {if (event.newState === 'closed') reset();});
    dialog.addEventListener('close',() => {if (!dialog.open) reset();});
    window.addEventListener('pagehide',reset);
    window.addEventListener('travel-account-switched',() => {accountChanged=true; unavailable(); if (dialog.open) dialog.close();});
    dialog.addEventListener('click',event => {
      if (event.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom) dialog.close();
    });
    share.addEventListener('click',async () => {
      if (!trip) return;
      const current = ++shareVersion, url = location.href;
      delete share.dataset.copied;
      share.disabled = true; shareStatus.textContent = '';
      if (urlField) urlField.hidden = true;
      try {
        if (navigator.share) {
          await navigator.share({title:trip.pageTitle || trip.title,text:trip.description,url});
          if (current === shareVersion) shareStatus.textContent = '已打开系统分享。';
        } else {
          await navigator.clipboard.writeText(url);
          if (current === shareVersion) {share.dataset.copied = 'true'; shareStatus.textContent = '行程链接已复制。';}
        }
      } catch (error) {
        if (current !== shareVersion || error?.name === 'AbortError') return;
        shareStatus.textContent = '可以手动复制行程链接。';
        if (urlField) {urlField.value = url; urlField.hidden = false; urlField.focus(); urlField.select();}
      } finally {if (current === shareVersion) share.disabled = false;}
    });
    download.addEventListener('click',async () => {
      const chosen = selected();
      if (!chosen.length || busy) return;
      const current = ++version; busy = true; status.textContent = ''; updateButton();
      try {
        if (!window.TravelRoutes) throw new Error('暂时无法验证行程权限，请刷新后重试');
        const latest = await Promise.all(chosen.map(async route => {
          const state = await window.TravelRoutes.load(route.slug,{required:true});
          if (!state || state.denied || state.online === false) throw new Error('暂时无法验证行程权限，请联网后重试。');
          return window.TravelRoutes.apply(route,state);
        }));
        if (current !== version) return;
        const result = window.TravelItineraryExport.create(latest);
        const blob = new Blob([result.bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
        const url = URL.createObjectURL(blob), anchor = document.createElement('a');
        anchor.href = url; anchor.download = result.filename; document.body.append(anchor); anchor.click(); anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url),60000);
        status.textContent = '已生成行程单，可在浏览器下载列表中打开。';
      } catch (error) {
        if (current === version) status.textContent = error.message || '导出失败，请重试。';
      } finally {
        if (current === version) {busy = false; updateButton();}
      }
    });
    if (window.travelRouteReady) window.travelRouteReady.then(populate).catch(unavailable);
    else populate();
  }
  start();
})();
