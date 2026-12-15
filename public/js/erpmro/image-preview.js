(() => {
    const triggers = [...document.querySelectorAll('[data-image-preview-src]')];
    if (!triggers.length) return;

    const preview = document.createElement('div');
    preview.id = 'mro-image-preview';
    preview.className = 'mro-image-preview';
    preview.setAttribute('role', 'tooltip');
    preview.hidden = true;

    const image = document.createElement('img');
    const caption = document.createElement('p');
    preview.append(image, caption);
    document.body.append(preview);

    let activeTrigger = null;
    let hideTimer = null;

    function positionPreview() {
        if (!activeTrigger || preview.hidden) return;

        const target = activeTrigger.getBoundingClientRect();
        const popup = preview.getBoundingClientRect();
        const gap = 10;
        let left = target.right + gap;
        if (left + popup.width > window.innerWidth - gap) left = target.left - popup.width - gap;
        left = Math.max(gap, Math.min(left, window.innerWidth - popup.width - gap));

        let top = target.top;
        if (top + popup.height > window.innerHeight - gap) top = target.bottom - popup.height;
        top = Math.max(gap, Math.min(top, window.innerHeight - popup.height - gap));

        preview.style.left = `${left}px`;
        preview.style.top = `${top}px`;
    }

    function hidePreview() {
        activeTrigger?.removeAttribute('aria-describedby');
        activeTrigger = null;
        preview.hidden = true;
        image.removeAttribute('src');
    }

    function showPreview(trigger) {
        window.clearTimeout(hideTimer);
        if (activeTrigger === trigger && !preview.hidden) return;

        activeTrigger?.removeAttribute('aria-describedby');
        activeTrigger = trigger;
        trigger.setAttribute('aria-describedby', preview.id);
        image.alt = trigger.dataset.imagePreviewAlt || 'Ảnh vật tư';
        caption.textContent = image.alt;
        preview.hidden = false;
        image.onerror = () => {
            if (activeTrigger === trigger) hidePreview();
        };
        image.onload = () => {
            if (activeTrigger === trigger) positionPreview();
        };
        image.src = trigger.dataset.imagePreviewSrc;
        positionPreview();
    }

    function scheduleHide() {
        window.clearTimeout(hideTimer);
        hideTimer = window.setTimeout(() => {
            if (
                activeTrigger &&
                (activeTrigger.matches(':hover') || activeTrigger === document.activeElement)
            )
                return;
            hidePreview();
        }, 120);
    }

    triggers.forEach((trigger) => {
        trigger.addEventListener('pointerenter', () => showPreview(trigger));
        trigger.addEventListener('pointerleave', scheduleHide);
        trigger.addEventListener('focus', () => showPreview(trigger));
        trigger.addEventListener('blur', scheduleHide);
    });

    window.addEventListener('resize', positionPreview);
    window.addEventListener('scroll', positionPreview, true);
})();
