/* 부천시 버스쉘터 광고 지도 — ㈜세종미디어그룹 */
(function () {
  'use strict';
  var GRADES = [
    { key: 'SSA', label: 'SSA', color: '#e03131' },
    { key: 'SA', label: 'SA', color: '#1c64f2' },
    { key: 'A', label: 'A', color: '#2f9e44' },
    { key: '', label: '미지정', color: '#9aa1ac' }
  ];
  var GCOLOR = {}; GRADES.forEach(function (g) { GCOLOR[g.key] = g.color; });
  var UNREG = '<span class="unreg">미등록</span>';
  var BUS_ZOOM = 16;          // 이 확대 단계부터 버스 모양 아이콘
  var POI_ZOOM = 15;          // 이 확대 단계부터 주요 건물 이름
  var BUS_SVG = '<svg viewBox="0 0 24 24"><path d="M6 3h12a3 3 0 0 1 3 3v10a2 2 0 0 1-1 1.7V20a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H7v1a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-2.3A2 2 0 0 1 3 16V6a3 3 0 0 1 3-3zm0 3v5h12V6zm1.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm9 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z"/></svg>';

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var won = function (n) { return n == null ? null : n.toLocaleString('ko-KR') + '원'; };
  var man = function (n) { return n % 10000 === 0 ? (n / 10000) + '만' : n.toLocaleString('ko-KR'); };
  var isMobile = function () { return window.matchMedia('(max-width: 820px)').matches; };

  var DATA, STOPS = [], map, markers = {}, selId = null, state = { q: '', gu: '', dong: '', grades: { SSA: 1, SA: 1, A: 1, '': 1 } };

  function feeText(s, short) {
    if (s.priceMin == null) return null;
    if (s.priceMin === s.priceMax) return (short ? '월 ' + man(s.priceMin) + '원' : '월 ' + won(s.priceMin));
    return short ? '월 ' + man(s.priceMin) + '~' + man(s.priceMax) + '원' : '월 ' + won(s.priceMin) + ' ~ ' + won(s.priceMax);
  }
  function gradeBadge(g) { return '<span class="badge ' + (g ? 'g-' + g : 'g-none') + '">' + (g || '미지정') + '</span>'; }

  /* ---------- 지도 ---------- */
  function initMap() {
    map = L.map('map', { zoomControl: true, minZoom: 11, maxZoom: 19, preferCanvas: false }).setView([37.503, 126.783], 13);
    map.zoomControl.setPosition('topright');
    // 배경지도: OpenStreetMap (도로·지하철·건물 이름 표시). 인터넷 주소(https)로 열어야 표시됩니다.
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 기여자'
    }).addTo(map);

    // 지하철역
    var subLayer = L.layerGroup().addTo(map);
    (DATA.subway || []).forEach(function (s) {
      L.marker([s.lat, s.lng], { interactive: false, keyboard: false, zIndexOffset: -500,
        icon: L.divIcon({ className: '', html: '<div class="sub-mk"><i></i><span>' + esc(s.name) + '</span></div>', iconSize: [120, 20], iconAnchor: [9, 10] })
      }).addTo(subLayer);
    });
    // 주요 건물
    var poiLayer = L.layerGroup();
    var POI_TXT = { hospital: '병', apartment: '아', townhall: '관', mall: '쇼', school: '대' };
    (DATA.pois || []).forEach(function (p) {
      L.marker([p.lat, p.lng], { interactive: false, keyboard: false, zIndexOffset: -800,
        icon: L.divIcon({ className: '', html: '<div class="poi-mk poi-' + p.kind + '"><b>' + POI_TXT[p.kind] + '</b>' + esc(p.name) + '</div>', iconSize: [160, 16], iconAnchor: [8, 8] })
      }).addTo(poiLayer);
    });

    STOPS.forEach(function (s) {
      var m = L.marker([s.lat, s.lng], { icon: iconFor(s, false), riseOnHover: true, title: s.no + '. ' + s.name + ' (' + s.id + ')', alt: s.name });
      m.on('click', function () { select(s.id, { fromMap: true }); });
      m.bindTooltip(s.no + '. ' + esc(s.name), { direction: 'top', offset: [0, -14], className: 'tt' });
      markers[s.id] = m;
    });

    map.on('zoomend', function () {
      var z = map.getZoom();
      STOPS.forEach(function (s) { markers[s.id].setIcon(iconFor(s, s.id === selId)); });
      if (z >= POI_ZOOM) { if (!map.hasLayer(poiLayer)) poiLayer.addTo(map); } else if (map.hasLayer(poiLayer)) map.removeLayer(poiLayer);
      if (z >= 13) { if (!map.hasLayer(subLayer)) subLayer.addTo(map); } else if (map.hasLayer(subLayer)) map.removeLayer(subLayer);
    });

    // 범례
    $('legend').innerHTML = '<b style="font-size:12px">광고 등급</b>' + GRADES.map(function (g) {
      return '<div><i style="background:' + g.color + '"></i>' + g.label + '</div>';
    }).join('') + '<div style="margin-top:3px;color:#5b6475;font-size:11px">숫자 = 목록 번호</div>';
  }

  function iconFor(s, sel) {
    var z = map ? map.getZoom() : 13, c = GCOLOR[s.grade] || GCOLOR[''];
    if (z >= BUS_ZOOM) {
      return L.divIcon({ className: '', iconSize: [90, 56], iconAnchor: [45, 56],
        html: '<div class="bus' + (sel ? ' sel' : '') + '"><div class="b" style="background:' + c + '">' + BUS_SVG + '</div><div class="t">' + s.no + ' · ' + esc(s.id) + '</div></div>' });
    }
    var d = z >= 14 ? 26 : z >= 13 ? 22 : 12;
    return L.divIcon({ className: '', iconSize: [d, d], iconAnchor: [d / 2, d / 2],
      html: '<div class="mk' + (d < 20 ? ' dot' : '') + (sel ? ' sel' : '') + '" style="width:' + d + 'px;height:' + d + 'px;background:' + c + '">' + s.no + '</div>' });
  }

  /* ---------- 목록 / 필터 ---------- */
  function matches(s) {
    if (!state.grades[s.grade]) return false;
    if (state.gu && s.gu !== state.gu) return false;
    if (state.dong && s.dong !== state.dong) return false;
    if (state.q) {
      var q = state.q.replace(/\s+/g, '').toLowerCase();
      var hay = (s.id + s.name + s.gu + s.dong + String(s.no)).replace(/\s+/g, '').toLowerCase();
      if (hay.indexOf(q) < 0 && hay.replace(/[.·]/g, '').indexOf(q.replace(/[.·]/g, '')) < 0) return false;
    }
    return true;
  }

  function render() {
    var vis = STOPS.filter(matches), faces = 0;
    var html = vis.map(function (s) {
      faces += s.faces.length;
      var fee = feeText(s, true);
      return '<li class="item' + (s.id === selId ? ' on' : '') + '" data-id="' + s.id + '" tabindex="0">' +
        '<span class="num ' + (s.grade ? 'g-' + s.grade : 'g-none') + '">' + s.no + '</span>' +
        '<div class="body"><div class="nm">' + esc(s.name) + '</div>' +
        '<div class="meta">' + gradeBadge(s.grade) + '<span>No.' + esc(s.id) + '</span><span>' + esc(s.gu) + ' ' + esc(s.dong) + '</span><span>광고면 ' + s.faces.length + '</span></div>' +
        '<div class="fee">' + (fee || '<span class="unreg">광고료 미등록</span>') + '</div></div></li>';
    }).join('');
    $('list').innerHTML = html || '<li class="empty">조건에 맞는 정류장이 없습니다.<br>검색어나 필터를 바꿔 보세요.</li>';
    $('cnt').textContent = vis.length; $('cntFaces').textContent = faces; $('tabCount').textContent = '(' + vis.length + ')';
    var visSet = {}; vis.forEach(function (s) { visSet[s.id] = 1; });
    STOPS.forEach(function (s) {
      var m = markers[s.id];
      if (visSet[s.id]) { if (!map.hasLayer(m)) m.addTo(map); } else if (map.hasLayer(m)) map.removeLayer(m);
    });
    return vis;
  }

  function fitTo(list) {
    if (!list.length) return;
    if (list.length === 1) { map.setView([list[0].lat, list[0].lng], 17); return; }
    map.fitBounds(L.latLngBounds(list.map(function (s) { return [s.lat, s.lng]; })), { padding: [40, 40], maxZoom: 17 });
  }

  function initFilters() {
    var gus = {}, dongs = {};
    STOPS.forEach(function (s) { gus[s.gu] = 1; (dongs[s.gu] = dongs[s.gu] || {})[s.dong] = 1; });
    Object.keys(gus).sort().forEach(function (g) { $('selGu').insertAdjacentHTML('beforeend', '<option>' + esc(g) + '</option>'); });
    function fillDong() {
      var src = state.gu ? Object.keys(dongs[state.gu] || {}) : [].concat.apply([], Object.keys(dongs).map(function (g) { return Object.keys(dongs[g]); }));
      src = src.filter(function (v, i, a) { return a.indexOf(v) === i; }).sort();
      $('selDong').innerHTML = '<option value="">전체 동</option>' + src.map(function (d) { return '<option>' + esc(d) + '</option>'; }).join('');
      $('selDong').value = state.dong;
    }
    fillDong();
    var counts = {}; STOPS.forEach(function (s) { counts[s.grade] = (counts[s.grade] || 0) + 1; });
    $('gradeChips').innerHTML = GRADES.filter(function (g) { return counts[g.key]; }).map(function (g) {
      return '<span class="chip" role="button" tabindex="0" data-g="' + g.key + '"><i style="background:' + g.color + '"></i>' + g.label + ' <small>' + counts[g.key] + '</small></span>';
    }).join('');

    var t;
    $('q').addEventListener('input', function (e) {
      clearTimeout(t); t = setTimeout(function () {
        state.q = e.target.value.trim(); var v = render();
        if (state.q && v.length) fitTo(v);
      }, 150);
    });
    $('q').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { var v = STOPS.filter(matches); if (v.length) { select(v[0].id); e.target.blur(); } }
    });
    $('selGu').addEventListener('change', function (e) { state.gu = e.target.value; state.dong = ''; fillDong(); fitTo(render()); });
    $('selDong').addEventListener('change', function (e) { state.dong = e.target.value; fitTo(render()); });
    $('gradeChips').addEventListener('click', function (e) {
      var c = e.target.closest('.chip'); if (!c) return;
      var g = c.getAttribute('data-g'); state.grades[g] = state.grades[g] ? 0 : 1;
      c.classList.toggle('off', !state.grades[g]); render();
    });
    $('gradeChips').addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.target.click(); } });
    $('btnReset').addEventListener('click', resetFilters);
    $('list').addEventListener('click', function (e) { var li = e.target.closest('.item'); if (li) select(li.getAttribute('data-id')); });
    $('list').addEventListener('keydown', function (e) { if (e.key === 'Enter') { var li = e.target.closest('.item'); if (li) select(li.getAttribute('data-id')); } });
  }

  function resetFilters() {
    state = { q: '', gu: '', dong: '', grades: { SSA: 1, SA: 1, A: 1, '': 1 } };
    $('q').value = ''; $('selGu').value = ''; $('selGu').dispatchEvent(new Event('change'));
    Array.prototype.forEach.call(document.querySelectorAll('.chip'), function (c) { c.classList.remove('off'); });
  }

  /* ---------- 선택 / 상세 ---------- */
  function select(id, opt) {
    opt = opt || {};
    var s = STOPS.find(function (x) { return x.id === id; }); if (!s) return;
    var prev = selId; selId = id;
    if (prev && markers[prev]) { markers[prev].setIcon(iconFor(STOPS.find(function (x) { return x.id === prev; }), false)); markers[prev].setZIndexOffset(0); }
    if (!map.hasLayer(markers[id])) markers[id].addTo(map);
    markers[id].setIcon(iconFor(s, true)); markers[id].setZIndexOffset(2000);
    Array.prototype.forEach.call(document.querySelectorAll('.item.on'), function (el) { el.classList.remove('on'); });
    var li = document.querySelector('.item[data-id="' + id + '"]');
    if (li) { li.classList.add('on'); if (!opt.noScroll) li.scrollIntoView({ block: 'nearest' }); }
    var z = Math.max(map.getZoom(), 16);
    if (isMobile()) { map.setView([s.lat, s.lng], z, { animate: false }); }
    else map.flyTo([s.lat, s.lng], z, { duration: .5 });
    showDetail(s);
    if (history.replaceState) history.replaceState(null, '', '#stop=' + id);
  }

  function specRows(s) {
    var combos = [['양면', '조명'], ['양면', '비조명'], ['단면', '조명'], ['단면', '비조명']];
    return combos.map(function (c) {
      var f = s.faces.filter(function (x) { return x.side === c[0] && x.lit === c[1]; });
      var p = f.map(function (x) { return x.price; }).filter(function (x) { return x; });
      var price = !f.length ? '<span class="unreg">해당 없음</span>' : !p.length ? UNREG :
        (Math.min.apply(null, p) === Math.max.apply(null, p) ? won(p[0]) : won(Math.min.apply(null, p)) + ' ~ ' + won(Math.max.apply(null, p)));
      return '<tr><td>' + c[0] + ' · ' + c[1] + '</td><td class="r">' + (f.length ? f.length + '면' : '-') + '</td><td class="r">' + price + '</td></tr>';
    }).join('');
  }

  function showDetail(s) {
    var d = $('detail');
    var fee = feeText(s);
    var kakaoMap = 'https://map.kakao.com/link/map/' + encodeURIComponent(s.name + ' (' + s.id + ')') + ',' + s.lat + ',' + s.lng;
    var kakaoRv = 'https://map.kakao.com/link/roadview/' + s.lat + ',' + s.lng;
    var photos = s.photos && s.photos.length ? '<div class="photos' + (s.photos.length === 1 ? ' one' : '') + '">' + s.photos.map(function (p, i) {
      return '<button type="button" data-i="' + i + '" aria-label="현장 사진 ' + (i + 1) + ' 크게 보기"><img loading="lazy" src="photos/' + p.replace('.jpg', '_s.jpg') + '" alt="' + esc(s.name) + ' 현장 사진 ' + (i + 1) + '"></button>';
    }).join('') + '</div><p class="note">사진을 누르면 크게 볼 수 있습니다. 촬영 시점의 광고물이 보일 수 있습니다.</p>' : '<p>' + UNREG + ' <span class="note">(현장 사진 준비 중)</span></p>';

    d.innerHTML =
      '<div class="d-head"><button type="button" id="dBack">← 목록</button><span class="sp"></span><button type="button" id="dMap">지도에서 보기</button></div>' +
      '<div class="d-body">' +
      '<div class="d-title"><span class="num ' + (s.grade ? 'g-' + s.grade : 'g-none') + '">' + s.no + '</span><div><h2>' + esc(s.name) + '</h2><div class="idline">정류소 번호 <b>' + esc(s.id) + '</b> · ' + gradeBadge(s.grade) + '</div></div></div>' +
      '<dl class="kv">' +
      '<dt>① 정류소</dt><dd>' + esc(s.id) + ' · ' + esc(s.name) + '</dd>' +
      '<dt>② 위치</dt><dd>경기도 부천시 ' + esc(s.gu) + ' ' + esc(s.dong) + '</dd>' +
      '<dt>&nbsp;&nbsp;&nbsp;진행 방향</dt><dd>' + (s.toward ? esc(s.toward) + ' 방면' : UNREG) + '</dd>' +
      '<dt>③ 광고 등급</dt><dd>' + gradeBadge(s.grade) + (s.grade ? '' : ' ' + UNREG) + '</dd>' +
      '<dt>④ 월 광고료</dt><dd>' + (fee ? '<span class="fee-big">' + fee + '</span><div class="note" style="margin-top:2px">광고면 1면 기준 · <b>부가세(VAT) 별도</b> · 제작비 별도 없음</div>' : UNREG) + '</dd>' +
      '<dt>경유 노선</dt><dd>' + (s.routes && s.routes.length ? '<div class="routes">' + s.routes.map(function (r) { return '<span>' + esc(r) + '</span>'; }).join('') + '</div>' : (s.routeCount ? s.routeCount + '개 노선' : UNREG)) + '</dd>' +
      '</dl>' +
      '<div class="sec"><h3>⑤ 규격별 가격 (월, 부가세 별도)</h3><table class="spec"><thead><tr><th>규격</th><th class="r">면 수</th><th class="r">월 광고료</th></tr></thead><tbody>' + specRows(s) + '</tbody></table></div>' +
      '<div class="sec"><h3>광고면 상세</h3><table class="faces"><thead><tr><th>면</th><th>규격</th><th>출력 사이즈(mm)<br>차도면 / 인도면</th><th class="r">월 광고료</th></tr></thead><tbody>' +
      s.faces.map(function (f) {
        return '<tr><td><b>' + esc(f.code || '-') + '</b></td><td>' + (f.side || UNREG) + '<br>' + (f.lit || UNREG) + '</td><td>' + (esc(f.inner) || (f.side === '단면' ? '<span class="unreg">해당 없음</span>' : UNREG)) + '<br>' + (esc(f.outer) || UNREG) + '</td><td class="r">' + (f.price ? won(f.price) : UNREG) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="sec"><h3>⑥ 현장 사진</h3>' + photos + '</div>' +
      '<div class="sec"><h3>⑦ 로드뷰 · ⑧ 위치</h3><div class="links"><a class="fill" href="' + kakaoRv + '" target="_blank" rel="noopener">카카오 로드뷰</a><a href="' + kakaoMap + '" target="_blank" rel="noopener">카카오맵 위치</a></div>' +
      '<p class="note">좌표: ' + s.lat.toFixed(6) + ', ' + s.lng.toFixed(6) + ' · 진행 방향은 경기버스정보(GBIS) 노선 순서 기준 다음 정류소입니다.</p></div>' +
      '<p class="note" style="margin-top:22px">모든 광고료는 부가세(VAT) 별도 금액이며, 제작비는 별도로 받지 않습니다. 광고료·규격은 ' + esc(DATA.meta.asOf) + ' 기준 자료이며 계약 시 달라질 수 있습니다. 정확한 집행 가능 여부는 ㈜세종미디어그룹에 문의해 주세요.</p>' +
      '</div>';
    d.hidden = false; d.scrollTop = 0;
    document.body.classList.add('show-detail');
    $('dBack').onclick = closeDetail;
    $('dMap').onclick = function () { if (isMobile()) { document.body.classList.remove('show-detail', 'show-list'); setTab('map'); setTimeout(function () { map.invalidateSize(); map.setView([s.lat, s.lng], Math.max(map.getZoom(), 17)); }, 30); } else map.flyTo([s.lat, s.lng], 18, { duration: .5 }); };
    Array.prototype.forEach.call(d.querySelectorAll('.photos button'), function (b) {
      b.onclick = function () { openLightbox(s, +b.getAttribute('data-i')); };
    });
  }

  function closeDetail() {
    $('detail').hidden = true; document.body.classList.remove('show-detail');
    if (isMobile()) setTab('list');
    var li = document.querySelector('.item.on'); if (li) li.scrollIntoView({ block: 'center' });
  }

  /* ---------- 모바일 탭 ---------- */
  function setTab(t) {
    $('tabMap').classList.toggle('on', t === 'map'); $('tabList').classList.toggle('on', t === 'list');
    document.body.classList.toggle('show-list', t === 'list');
    if (t === 'map') { document.body.classList.remove('show-detail'); setTimeout(function () { map.invalidateSize(); }, 30); }
  }

  /* ---------- 사진 확대 ---------- */
  var lb = { s: null, i: 0, scale: 1, x: 0, y: 0, base: 1 };
  function openLightbox(s, i) { lb.s = s; $('lightbox').hidden = false; showPhoto(i); document.addEventListener('keydown', lbKey); }
  function closeLightbox() { $('lightbox').hidden = true; document.removeEventListener('keydown', lbKey); }
  function lbKey(e) { if (e.key === 'Escape') closeLightbox(); if (e.key === 'ArrowLeft') showPhoto(lb.i - 1); if (e.key === 'ArrowRight') showPhoto(lb.i + 1); if (e.key === '+') zoomBy(1.4); if (e.key === '-') zoomBy(1 / 1.4); }
  function showPhoto(i) {
    var n = lb.s.photos.length; lb.i = (i + n) % n;
    var img = $('lbImg');
    img.onload = function () { fitPhoto(); };
    img.src = 'photos/' + lb.s.photos[lb.i];
    img.alt = lb.s.name + ' 현장 사진';
    $('lbCap').textContent = lb.s.no + '. ' + lb.s.name + ' (' + lb.s.id + ') · ' + (lb.i + 1) + ' / ' + n;
    $('lbPrev').style.display = $('lbNext').style.display = n > 1 ? '' : 'none';
  }
  function fitPhoto() {
    var st = $('lbStage'), img = $('lbImg');
    var w = img.naturalWidth || 1, h = img.naturalHeight || 1;
    lb.base = Math.min(st.clientWidth / w, st.clientHeight / h, 1);
    lb.scale = lb.base; lb.x = (st.clientWidth - w * lb.scale) / 2; lb.y = (st.clientHeight - h * lb.scale) / 2; apply();
  }
  function apply() { var img = $('lbImg'); img.style.left = '0'; img.style.top = '0'; img.style.transform = 'translate(' + lb.x + 'px,' + lb.y + 'px) scale(' + lb.scale + ')'; }
  function zoomBy(f, cx, cy) {
    var st = $('lbStage'); if (cx == null) { cx = st.clientWidth / 2; cy = st.clientHeight / 2; }
    var ns = Math.min(Math.max(lb.scale * f, lb.base), lb.base * 6); f = ns / lb.scale;
    lb.x = cx - (cx - lb.x) * f; lb.y = cy - (cy - lb.y) * f; lb.scale = ns; apply();
  }
  function initLightbox() {
    var st = $('lbStage');
    $('lbClose').onclick = closeLightbox; $('lbPrev').onclick = function () { showPhoto(lb.i - 1); }; $('lbNext').onclick = function () { showPhoto(lb.i + 1); };
    $('lbIn').onclick = function () { zoomBy(1.5); }; $('lbOut').onclick = function () { zoomBy(1 / 1.5); }; $('lbFit').onclick = fitPhoto;
    st.addEventListener('wheel', function (e) { e.preventDefault(); var r = st.getBoundingClientRect(); zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    st.addEventListener('dblclick', function (e) { var r = st.getBoundingClientRect(); if (lb.scale > lb.base * 1.05) fitPhoto(); else zoomBy(2.5, e.clientX - r.left, e.clientY - r.top); });
    var pts = {}, last = null, pinch = null;
    st.addEventListener('pointerdown', function (e) { st.setPointerCapture(e.pointerId); pts[e.pointerId] = [e.clientX, e.clientY]; last = [e.clientX, e.clientY]; pinch = null; });
    st.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId]) return; pts[e.pointerId] = [e.clientX, e.clientY];
      var ids = Object.keys(pts);
      if (ids.length === 2) {
        var a = pts[ids[0]], b = pts[ids[1]], dd = Math.hypot(a[0] - b[0], a[1] - b[1]), r = st.getBoundingClientRect();
        if (pinch) zoomBy(dd / pinch, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top);
        pinch = dd;
      } else if (last) { lb.x += e.clientX - last[0]; lb.y += e.clientY - last[1]; last = [e.clientX, e.clientY]; apply(); }
    });
    var up = function (e) { delete pts[e.pointerId]; last = null; pinch = null; };
    st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
    window.addEventListener('resize', function () { if (!$('lightbox').hidden) fitPhoto(); });
  }

  /* ---------- 시작 ---------- */
  function start(data) {
    DATA = data;
    STOPS = data.stops.slice().sort(function (a, b) {
      return a.gu.localeCompare(b.gu, 'ko') || a.dong.localeCompare(b.dong, 'ko') || a.id.localeCompare(b.id);
    });
    STOPS.forEach(function (s, i) { s.no = i + 1; });
    $('asOf').textContent = data.meta.asOf + ' 기준 · ' + data.meta.stopCount + '개 정류장';
    initMap(); initFilters(); initLightbox();
    var vis = render();
    $('btnAll').onclick = function () { resetFilters(); closeDetailSilently(); if (isMobile()) setTab('map'); setTimeout(function () { map.invalidateSize(); fitTo(STOPS); }, 40); };
    $('tabMap').onclick = function () { setTab('map'); };
    $('tabList').onclick = function () { $('detail').hidden = true; document.body.classList.remove('show-detail'); setTab('list'); };
    fitTo(vis);
    var m = location.hash.match(/stop=(\d{5})/);
    if (m) setTimeout(function () { select(m[1]); }, 300);
  }
  function closeDetailSilently() { $('detail').hidden = true; document.body.classList.remove('show-detail'); }

  fetch('data/stops.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(start).catch(function (e) {
    document.getElementById('list').innerHTML = '<li class="empty">자료를 불러오지 못했습니다. 새로고침해 주세요.</li>';
    console.error(e);
  });
})();
