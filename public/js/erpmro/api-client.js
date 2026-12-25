window.erpmroApi = Object.freeze({
    async request(url, options = {}, fallbackMessage = 'Không thể tải dữ liệu.') {
        const response = await fetch(url, options);
        const result = await response.json().catch(() => null);
        if (!response.ok) throw new Error(result?.error || fallbackMessage);
        if (!result) throw new Error(fallbackMessage);
        return result;
    },
    post(url, data, fallbackMessage) {
        return this.request(
            url,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            },
            fallbackMessage
        );
    },
    postForm(url, fields, fallbackMessage) {
        const body = fields instanceof URLSearchParams ? fields : new URLSearchParams(fields);
        return this.request(
            url,
            {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/x-www-form-urlencoded'
                },
                body: body.toString()
            },
            fallbackMessage
        );
    },
    setFormValues(form, values) {
        for (const [name, value] of Object.entries(values || {})) {
            const field = form.elements.namedItem(name);
            if (!field) continue;
            if (field.type === 'checkbox')
                field.checked = value === true || value === 1 || value === '1';
            else field.value = value ?? '';
        }
    },
    bindForm({
        form,
        submitButton = form?.querySelector('[type="submit"]'),
        errorElement,
        validate,
        request,
        onSuccess,
        getButtonText = () => submitButton?.textContent || '',
        getLoadingText = () => 'Đang lưu…',
        fallbackMessage = 'Không thể lưu dữ liệu.'
    }) {
        if (!form || !submitButton || typeof request !== 'function') return;

        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (submitButton.disabled || !form.reportValidity()) return;

            errorElement?.setAttribute('hidden', '');
            if (errorElement) errorElement.textContent = '';
            const validationMessage = validate?.();
            if (validationMessage) {
                if (errorElement) {
                    errorElement.textContent = validationMessage;
                    errorElement.removeAttribute('hidden');
                }
                return;
            }

            const originalLabel = getButtonText();
            submitButton.disabled = true;
            submitButton.textContent = getLoadingText();
            try {
                const result = await request();
                await onSuccess?.(result);
            } catch (error) {
                if (errorElement) {
                    errorElement.textContent = error.message || fallbackMessage;
                    errorElement.removeAttribute('hidden');
                }
            } finally {
                submitButton.disabled = false;
                submitButton.textContent = originalLabel;
            }
        });
    }
});
