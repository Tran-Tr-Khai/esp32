const page = document.querySelector('.mes-page');
const nav = page.querySelector('.mes-sidebar');
const buttons = [...nav.querySelectorAll('button')];
const title = page.querySelector('h1');
const panel = page.querySelector('.mes-thumbnails');
let selected;
let observer;
let activeThumb;

function syncTitle() {
    title.textContent = selected.textContent;
    const offset = selected.getBoundingClientRect().left - nav.getBoundingClientRect().left;
    if (offset < 0 || offset + selected.offsetWidth > nav.clientWidth) {
        nav.scrollLeft += offset - (nav.clientWidth - selected.offsetWidth) / 2;
    }
}

function updateThumbnails() {
    observer?.disconnect();
    panel.replaceChildren();
    activeThumb = null;
    if (!panel.clientWidth) return;

    const group = document.getElementById(selected.getAttribute('aria-controls'));
    const thumbs = new Map();
    observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
            if (!entry.isIntersecting || !thumbs.has(entry.target) || !group.classList.contains('active')) continue;
            activeThumb?.classList.remove('active-thumb');
            activeThumb = thumbs.get(entry.target);
            activeThumb.classList.add('active-thumb');
            const offset = activeThumb.getBoundingClientRect().top - panel.getBoundingClientRect().top;
            if (offset < 0 || offset + activeThumb.height > panel.clientHeight) {
                panel.scrollTop += offset - panel.clientHeight / 2;
            }
        }
    }, { rootMargin: '-' + Math.floor(innerHeight * 0.42) + 'px 0px -' + Math.floor(innerHeight * 0.42) + 'px 0px' });

    for (const image of group.querySelectorAll('img')) {
        const button = document.createElement('button');
        button.type = 'button';
        const thumb = new Image();
        thumb.alt = '';
        thumb.loading = 'lazy';
        thumb.src = image.src;
        thumb.className = 'right-thumb';
        button.append(thumb, image.alt);
        button.addEventListener('click', () => {
            const top = image.getBoundingClientRect().top + window.scrollY - nav.offsetHeight - 20;
            window.scrollTo({ top });
        });
        panel.append(button);
        thumbs.set(image, thumb);
        observer.observe(image);
    }
}

function selectGroup() {
    selected = buttons.find(button => '#' + button.getAttribute('aria-controls') === location.hash) || buttons[0];
    for (const button of buttons) {
        const active = button === selected;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
        document.getElementById(button.getAttribute('aria-controls')).classList.toggle('active', active);
    }
    syncTitle();
    updateThumbnails();
    if (title.getBoundingClientRect().top < nav.offsetHeight + 8) {
        window.scrollTo({ top: 0 });
    }
}

nav.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button !== selected) history.pushState(null, '', '#' + button.getAttribute('aria-controls'));
    selectGroup();
});
window.addEventListener('popstate', selectGroup);
window.addEventListener('app-language-change', syncTitle);
selectGroup();
new ResizeObserver(() => {
    page.style.setProperty('--mes-nav-height', nav.offsetHeight + 'px');
    syncTitle();
}).observe(nav);
let panelWidth = panel.clientWidth;
new ResizeObserver(() => {
    if (panelWidth === panel.clientWidth) return;
    panelWidth = panel.clientWidth;
    updateThumbnails();
}).observe(panel);
