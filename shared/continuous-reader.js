// Embedded in each standalone study HTML; no external dependency is required.
function createContinuousReader(adapter) {
  const scroll = document.getElementById('reader-scroll');
  const stack = document.getElementById('reader-pages');
  const pageSelect = document.getElementById('reader-page');
  let documentKey = null;
  let entries = [];
  let cards = [];
  let imageObserver = null;
  let frame = 0;
  let generation = 0;

  function selectPage(number) {
    const index = entries.findIndex(entry => entry.page === number);
    if (index < 0) return;
    adapter.state().page = number;
    pageSelect.value = String(number);
    document.getElementById('image-count').textContent = entries[index].label + ' · ' + (index + 1) + ' / ' + entries.length;
    document.getElementById('image-prev').disabled = index === 0;
    document.getElementById('image-next').disabled = index === entries.length - 1;
  }

  function trackScroll() {
    frame = 0;
    if (!cards.length || !adapter.isOpen()) return;
    const marker = scroll.getBoundingClientRect().top + Math.min(100, scroll.clientHeight * .2);
    let index = 0;
    for (let i = 0; i < cards.length; i++) {
      if (cards[i].getBoundingClientRect().top > marker) break;
      index = i;
    }
    selectPage(entries[index].page);
  }

  function scheduleTrack() {
    if (!frame) frame = requestAnimationFrame(trackScroll);
  }

  function offset(card) {
    return card.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop;
  }

  function jumpTo(number) {
    const index = entries.findIndex(entry => entry.page === number);
    if (index < 0) return;
    // Scroll only this reader, never the document behind the dialog.
    scroll.scrollTo({top: Math.max(0, offset(cards[index]) - 12), behavior: 'instant'});
    selectPage(number);
  }

  function destroy() {
    generation++;
    imageObserver?.disconnect();
    imageObserver = null;
    cancelAnimationFrame(frame);
    frame = 0;
    stack.replaceChildren();
    entries = [];
    cards = [];
    documentKey = null;
  }

  function build(descriptor) {
    destroy();
    const currentGeneration = generation;
    documentKey = descriptor.key + ':' + adapter.state().display;
    entries = descriptor.entries;
    const fragment = document.createDocumentFragment();
    const images = new Map();
    const imageMode = adapter.state().display !== 'text';
    pageSelect.replaceChildren(...entries.map(entry => new Option(entry.label, String(entry.page))));
    cards = entries.map(entry => {
      const card = document.createElement('section');
      card.className = 'reader-page';
      card.dataset.page = String(entry.page);
      card.setAttribute('aria-label', entry.label);
      const heading = document.createElement('h3');
      heading.className = 'reader-page-heading';
      heading.textContent = entry.label + (entry.title ? ' · ' + entry.title : '');
      card.append(heading);
      if (imageMode) {
        const image = document.createElement('img');
        image.width = entry.width || 1600;
        image.height = entry.height || 2100;
        image.alt = entry.label + (entry.title ? ' · ' + entry.title : '') + ' 원본 전체 페이지';
        image.decoding = 'async';
        image.style.aspectRatio = image.width + ' / ' + image.height;
        const error = document.createElement('p');
        error.className = 'reader-page-error';
        error.hidden = true;
        error.textContent = '이미지를 불러오지 못했습니다. 다른 페이지로 이동한 뒤 다시 돌아와 주세요.';
        image.addEventListener('error', () => { if (image.hasAttribute('src')) error.hidden = false; });
        image.addEventListener('load', () => { error.hidden = true; });
        images.set(image, entry);
        card.append(image, error);
      } else {
        const text = document.createElement('pre');
        text.className = 'reader-page-text';
        text.textContent = entry.text || '추출된 텍스트가 없습니다. 원본 페이지에서 확인해 주세요.';
        card.append(text);
      }
      fragment.append(card);
      return card;
    });
    stack.replaceChildren(fragment);
    if (imageMode) {
      imageObserver = new IntersectionObserver(changes => {
        if (generation !== currentGeneration) return;
        for (const change of changes) {
          const image = change.target;
          if (change.isIntersecting) {
            if (!image.hasAttribute('src')) image.src = images.get(image).image();
          } else {
            // Images remain embedded in the HTML; release distant decoded pages.
            image.removeAttribute('src');
          }
        }
      }, {root: scroll, rootMargin: '1400px 0px'});
      images.forEach((entry, image) => imageObserver.observe(image));
    }
  }

  function update() {
    const state = adapter.state();
    const descriptor = adapter.describe();
    if (!descriptor.entries.length) return;
    if (!descriptor.entries.some(entry => entry.page === state.page)) state.page = descriptor.entries[0].page;
    if (documentKey !== descriptor.key + ':' + state.display) build(descriptor);
    document.getElementById('image-title').textContent = descriptor.title;
    document.getElementById('reader-caption').textContent = '아래로 스크롤하면 다음 페이지가 이어집니다. ' + descriptor.caption;
    document.getElementById('reader-source').value = state.mode === 'book' ? 'book' : 'lecture-' + state.ch;
    document.getElementById('reader-return').textContent = state.mode === 'book' ? '해설로 돌아가기' : '현재 슬라이드 공부하기';
    document.getElementById('zoom-range').value = state.zoom;
    document.getElementById('zoom-range').disabled = state.display === 'text';
    document.getElementById('zoom-output').textContent = state.zoom + '%';
    stack.style.width = state.display === 'text' ? '100%' : state.zoom + '%';
    document.querySelectorAll('[data-reader-display]').forEach(button => {
      const selected = button.dataset.readerDisplay === state.display;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    jumpTo(state.page);
  }

  function zoom(value) {
    const state = adapter.state();
    const index = entries.findIndex(entry => entry.page === state.page);
    const card = cards[index];
    if (!card) return;
    const fraction = (scroll.scrollTop - offset(card)) / card.getBoundingClientRect().height;
    state.zoom = Number(value);
    stack.style.width = state.zoom + '%';
    document.getElementById('zoom-output').textContent = state.zoom + '%';
    scroll.scrollTop = offset(card) + fraction * card.getBoundingClientRect().height;
    selectPage(state.page);
  }

  window.addEventListener('resize', () => {
    if (!adapter.isOpen() || !cards.length) return;
    cancelAnimationFrame(frame);
    frame = 0;
    jumpTo(adapter.state().page);
  }, {passive: true});
  scroll.addEventListener('scroll', scheduleTrack, {passive: true});
  return {update, zoom, destroy};
}
